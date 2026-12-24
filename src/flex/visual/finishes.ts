import * as T from 'three'
import { deckFrameFinish } from './deckFinish.ts'
import { adapterAlloy, machinedAlloy, seatFinish } from './machinedAlloy.ts'
import { softenDirectHighlights } from './directHighlights.ts'
import { finishTipRack } from './mouldGloss.ts'
import { texture } from '../../world/assets'

/** One pass for a thin pane. Use the existing HDR environment and area lights
 * for both interfaces, avoiding a scene copy for each transparent surface. */
export function glazing(edge = false) {
  const pane = new T.MeshPhysicalMaterial({
    color: 0xc9dce0,
    ior: edge ? 1.54 : 1.49,
    metalness: 0,
    roughness: edge ? 0.23 : 0.096,
    transparent: true,
    depthWrite: false,
  })
  pane.customProgramCacheKey = () => (edge ? 'pane-cut' : 'pane-face')
  pane.onBeforeCompile = (program) => {
    program.fragmentShader = program.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
        float facing = clamp(abs(dot(normal, geometryViewDir)), 0., 1.);
        float f0 = material.specularColor.g;
        float interfaceF = f0 + (1. - f0) * pow(1. - facing, 5.);
        float reflection = 2. * interfaceF / (1. + interfaceF);
        // Thin-sheet Fresnel with multiple internal reflections. The cut
        // perimeter scatters more light and exposes longer paths in the sheet.
        float path = ${edge ? '.014' : '.0026'} / max(.28, facing);
        float absorption = 1. - exp(-${edge ? '11.' : '7.5'} * path);
        // Intersect the reflected ray with a finite diffuser. Real metres
        // keep the highlight attached to the set when the two leaves fold.
        vec3 origin = cameraPosition - vViewPosition * mat3(viewMatrix);
        vec3 ray = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
        vec3 card = vec3(.98, .74, 2.32);
        vec3 toward = normalize(vec3(.232,.27,-.12) - card);
        vec3 across = normalize(cross(vec3(0.,1.,0.), toward));
        float denom = dot(ray, toward);
        float t = dot(card-origin, toward) / min(-1.e-4, denom);
        vec3 hit = origin + t * ray - card;
        vec2 uv = vec2(dot(hit, across), dot(hit, cross(toward, across)));
        vec2 gap = abs(uv) - vec2(.175,1.055);
        float strip = (1. - smoothstep(-.045, .065, max(gap.x, gap.y))) * step(.001,t) * step(denom,-.001);
        strip *= smoothstep(-1.12, -.41, uv.y) * (.80 + .20 * smoothstep(-.17,.17,uv.x));
        vec3 direct = reflectedLight.directSpecular;
        vec3 incident = reflectedLight.indirectSpecular + direct / (1. + 11. * direct);
        // Roll off reflections from bright luminaires when viewing labels
        // straight through the sheet. Preserve reflections at grazing angles.
        float polar = smoothstep(.28, .92, facing);
        vec3 reflected = incident * ((2. - 1.04 * polar) / (1. + interfaceF));
        reflected += reflection * vec3(.59, .77, .89) * strip;
        float peak = max(reflected.r, max(reflected.g,reflected.b));
        float opacity = min(1., reflection + (1. - reflection) * absorption + .34 * peak / (.8 + peak));
        vec3 scatter = vec3(.036,.071,.084) * absorption;
        ${edge ? 'opacity = mix(opacity, 1., .48); scatter += .23 * totalDiffuse;' : ''}
        diffuseColor.a = opacity;
        outgoingLight = (reflected + scatter) / opacity;
        #include <opaque_fragment>
      `,
    )
  }
  return pane
}

type Surface = {
  family: 'powder' | 'satin'
  tile: number // metres
  slope: number // slope standard deviation in the roughest direction
  variation: number // roughness standard deviation
}

// The steepest signed channel in each tile has unit deviation. Keep powder relief
// finer than the scale of painted markings and the long strokes on aluminium.
const graphite: Surface = { family: 'powder', tile: 0.024, slope: 0.013, variation: 0.011 }
const silver: Surface = { family: 'powder', tile: 0.018, slope: 0.007, variation: 0.006 }
const moulded: Surface = { family: 'powder', tile: 0.032, slope: 0.009, variation: 0.007 }
const machined: Surface = { family: 'satin', tile: 0.088, slope: 0.011, variation: 0.013 }
const fastener: Surface = { family: 'satin', tile: 0.035, slope: 0.009, variation: 0.012 }

// Object-space metres, independent of the glTF decal UV sets and lightmap UVs.
// The three projections meet continuously at bevels. Mipmaps average signed
// slopes towards zero far from the viewer, leaving the base lobe intact.
const varyings = /* glsl */ `
  varying vec3 finishPosition;
  varying vec3 finishNormal;
`
const declarations = /* glsl */ `
  uniform mat3 normalMatrix;
  uniform sampler2D finishData;
  uniform vec3 finishParams;
  uniform float finishStrength;
`
const surfaceDetail = /* glsl */ `
  vec3 grainParams = finishParams;
  vec3 pFinish = finishPosition * grainParams.x;
  vec3 weights = finishNormal * finishNormal;
  weights *= weights;
  weights /= max(1e-5, dot(weights, vec3(1.)));
  vec3 xData = texture2D(finishData, pFinish.zy).rgb * (255./32.) - 4.;
  vec3 yData = texture2D(finishData, pFinish.xz).rgb * (255./32.) - 4.;
  vec3 zData = texture2D(finishData, pFinish.xy).rgb * (255./32.) - 4.;
  vec3 slope = vec3(0.,xData.g,xData.r) * weights.x
             + vec3(yData.r,0.,yData.g) * weights.y
             + vec3(zData.r,zData.g,0.) * weights.z;
  // Remove the inverse scale of the normal matrix so that an assembly in mm
  // gets the same microfacet distribution as the same mesh authored in metres.
  vec3 detail = normalMatrix * slope / max(1e-6, length(normalMatrix * finishNormal));
  detail -= normal * dot(normal, detail);
  normal = normalize(normal + faceDirection * detail * grainParams.y * finishStrength);
  float variation = dot(weights, vec3(xData.b, yData.b, zData.b));
  roughnessFactor = clamp(roughnessFactor + variation * grainParams.z * finishStrength, .12, 1.);
`

export function microFinish() {
  const strength = { value: 1 }
  const textures = new Set<T.Texture>()
  let filter = 4
  return {
    strength,
    polymer: { strength, map: undefined as T.Texture | undefined },
    track(t: T.Texture) {
      textures.add(t)
      t.anisotropy = filter
    },
    configure(q: { grain: number; anisotropy: number }) {
      strength.value = q.grain / 100
      if (filter === q.anisotropy) return
      filter = q.anisotropy
      for (const t of textures) {
        t.anisotropy = filter
        t.needsUpdate = true
      }
    },
  }
}
function detail(
  material: T.MeshStandardMaterial,
  data: T.Texture,
  grain: Surface,
  strength: { value: number },
) {
  const params = new T.Vector3(
    1 / grain.tile,
    grain.slope * (material.normalMap ? 0.22 : 1),
    grain.variation * (material.roughnessMap ? 0.35 : 1),
  )
  const original = material.onBeforeCompile
  const baseKey = material.customProgramCacheKey()
  const insert = material.name === 'MAT_FLEX_BRUSHED_METAL_INSERT'
  material.customProgramCacheKey = () => baseKey + (insert ? '/flex-insert-1' : '/flex-surface-1')
  material.onBeforeCompile = (shader, renderer) => {
    original.call(material, shader, renderer)
    // Limit the sharp direct glint on the brushed centre disk before
    // transmission downsampling spreads it across neighbouring wells.
    // Ambient metal reflections and the rest of the deck are unchanged.
    if (insert) shader.fragmentShader = softenDirectHighlights(shader.fragmentShader, 'insert')
    shader.uniforms.finishData = { value: data }
    shader.uniforms.finishStrength = strength
    shader.uniforms.finishParams = { value: params }
    shader.vertexShader =
      varyings +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        finishPosition = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
        finishNormal = normal;`,
      )
    shader.fragmentShader =
      varyings +
      declarations +
      shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n' + surfaceDetail,
      )
  }
}

// Conservative visual starting values for the R6.21 assets. Preserve authored
// print atlases, normal maps, steel anisotropy and per-vertex colour detail.
function recipe(m: T.MeshStandardMaterial, key: string): Surface | undefined {
  const n = m.name
  // Alpha-tested ink previously switched whole pixels on and off when its
  // mip level changed. Cover individual MSAA samples along the glyph edges.
  if (m.alphaTest > 0 && /^(MAT_FLEX_ENCLOSURE_INK_R10|R125_HOST_PRINT_ATLAS)/.test(n)) {
    m.alphaToCoverage = true
    m.alphaTest = 0.07
    if (m.map) m.map.anisotropy = 4
  }
  // Legacy modules carry their own fine normal maps. Keep their authored UVs
  // and print atlases. A second noise field would make neighbouring parts of
  // the same coating look different under a travelling specular highlight.
  if (m.normalMap && /^(MAT_FLEX_PAINT_|TC5_BAKED_PRINT_)/.test(n)) {
    m.normalScale.multiplyScalar(0.26)
  }
  if (
    /^MAT_(FLEX_(ALUMINUM|STEEL|DECK|LIGHT_COAT|BLACK_COAT|BLACK_POLYMER)|COLOR_MIDPLATE|LABWARE_PP|CLIP_BLUE)_R06/.test(
      n,
    ) &&
    m.normalMap &&
    m.roughnessMap
  ) {
    m.normalScale.multiplyScalar(0.46)
    // These maps encode mean metal roughness 0.23–0.29, before glTF factors.
    if (/ALUMINUM|STEEL|DECK/.test(n)) m.roughness = Math.max(0.96, m.roughness)
    if (n === 'MAT_FLEX_LIGHT_COAT_R06' && key === 'mod-hepa') {
      m.color.multiplyScalar(0.88)
      m.roughness *= 0.88
    }
    return
  }
  if (/^MAT_FLEX_PAINT_SILVER(\.\d+)?$|^MAT_FLEX_BASE_UNDERSIDE_SILVER$/.test(n)) {
    if (key === 'adapter') {
      adapterAlloy(m)
      if (m instanceof T.MeshPhysicalMaterial) m.clearcoat = 0
      return machined
    }
    const deck = /^col[123]$/.test(key) || n.endsWith('.002')
    if (!m.map) m.color.set(deck ? 0xb0b6b7 : 0xbec1c3)
    m.roughness = deck ? 0.39 : 0.36
    m.metalness = deck ? 0.72 : 0.48
    if (m instanceof T.MeshPhysicalMaterial) {
      m.clearcoat = deck ? 0.035 : 0.12
      m.clearcoatRoughness = 0.36
    }
    return deck ? machined : silver
  }
  if (
    /^MAT_FLEX_PAINT_BLACK(\.\d+)?$|^FLEX_REAR_FINE_BLACK_PAINT|^MAT_FLEX_CAVITY_FLOOR_BLACK$|^FLEX_SHELL_POWDER_EDGE$/.test(
      n,
    )
  ) {
    if (m.map) m.color.set(0xe4e7eb)
    else m.color.set(0x222529)
    m.metalness = 0.13
    m.roughness = 0.445
    if (m instanceof T.MeshPhysicalMaterial) {
      m.clearcoat = 0.075
      m.clearcoatRoughness = 0.375
    }
    return graphite
  }
  if (/powder coat with print|ink on black powder|shared black painted metal/.test(n)) {
    m.roughness = 0.465
    m.metalness = 0.13
    return graphite
  }
  if (n === 'MAT_FLEX_BRUSHED_METAL_INSERT') {
    // Existing metallic-roughness maps encode a mean roughness of 0.386.
    m.roughness = 0.93
    if (m instanceof T.MeshPhysicalMaterial && m.anisotropyMap) m.anisotropy = 0.57
    return machined
  }
  if (n === 'MAT_FLEX_ENCLOSURE_METAL_R10' || n === 'PROBE_SATIN_ALUMINIUM' || n === 'HMI_MACHINED_RAIL') {
    m.roughness = 0.326
    m.metalness = 0.9
    return machined
  }
  if (n === 'Rack.Graphite' || n.startsWith('Tray.')) {
    finishTipRack(m, n === 'Rack.Graphite' ? 'base' : 'tray')
    if (n === 'Tray.200ul') m.color.set(0xf0c029)
    return moulded
  }
  if (/^MAT_LABWARE_(BODY|SKIRT)$|^FLEX_PP_(MOLDED|CAVITY)/.test(n)) {
    m.metalness = 0
    return moulded
  }
  if (
    /^HMI_GRAPHITE_BEZEL|^MAT_FLEX_ENCLOSURE_POLYMER|^MAT_FLEX_BLACK_POLYMER|^R11_GRIPPER_DARK|^R2 plastic|painted polymer/.test(
      n,
    )
  ) {
    m.metalness = 0
    if (!m.roughnessMap) m.roughness = 0.54
    return moulded
  }
  if (
    /steel|fastener|screw|satin washer|SATIN_WASHER|BLACK_OXIDE|machined stainless|GRIPPER_(LIP|SLEEVE|PIN)/i.test(
      n,
    )
  ) {
    if (!m.roughnessMap) {
      m.metalness = Math.max(m.metalness, /dark|oxide/i.test(n) ? 0.55 : 0.88)
      m.roughness = T.MathUtils.clamp(m.roughness * 0.87, 0.19, 0.42)
    }
    return fastener
  }
}

export async function loadFinishes(control = microFinish()): Promise<(mesh: T.Mesh, key: string) => void> {
  const [powder, satin] = await Promise.all([texture('finish-powder.png'), texture('finish-satin.png')])
  const maps = { powder, satin }
  control.polymer.map = powder
  for (const data of Object.values(maps)) {
    data.wrapS = data.wrapT = T.RepeatWrapping
    data.colorSpace = T.NoColorSpace
    data.minFilter = T.LinearMipmapLinearFilter
    data.magFilter = T.LinearFilter
    control.track(data)
    data.generateMipmaps = true
    data.needsUpdate = true
  }
  const finished = new WeakSet<T.Material>()
  const frame = deckFrameFinish()
  return (mesh, key) => {
    const m = mesh.material
    if (!(m instanceof T.MeshStandardMaterial) || m.transparent) return
    if (!finished.has(m)) {
      finished.add(m)
      const region = key === 'mod-cycler' && seatFinish(m.name)
      if (region) return machinedAlloy(m, region)
      const surface = recipe(m, key)
      if (surface && !(m.normalMap && m.roughnessMap))
        detail(m, maps[surface.family], surface, control.strength)
    }
    // Frame ownership is per mesh even when the source paint was seen before.
    frame(mesh, key)
    if (mesh.material !== m) finished.add(mesh.material as T.Material)
  }
}
