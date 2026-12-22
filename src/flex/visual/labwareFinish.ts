import {
  BufferGeometry, Color, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Vector4, type Object3D,
} from 'three'
import { machinedAlloy, thermalAdapter } from './machinedAlloy.ts'
import { coatPlastic, type PolymerDetail } from '../geometry/polymerFinish.ts'
import { tipExterior } from '../geometry/tipExterior.ts'
import { amberFrame, type mouldSurfaces } from './mouldSurfaces.ts'
import { softenDirectHighlights } from './directHighlights.ts'
import { addMouldGloss, finishTipRack } from './mouldGloss.ts'

// Optical presets for the moulds. Thickness here is a shading distance in
// millimetres. It does not change the measured bore, seats or liquid profile.
// Transmission, surface roughness, thickness, diffuse haze, edge haze,
// transmitted blur, grazing highlight. Keep the plate clear at normal
// incidence and let curved walls and rolled rims catch the room light.
const resin = {
  optical: [.975, .105, .85, .008, .082, .136, .34],
  clear:   [.976, .115, 1.2, .008, .086, .149, .24],
  rim:     [.91, .120, .92, .024, .131, .163, .39],
  skirt:   [.963, .129, 2.1, .012, .097, .164, .28],
  window:  [.99, .093, .51, .004, .028, .100, .36],
  acrylic: [.99, .086, .87, .005, .029, .105, .14],
  emboss:  [.72, .130, 1.1, .062, .115, .174, .32],
  cup:     [.865, .149, .58, .028, .148, .234, .25],
  satin:   [.83, .155, .96, .041, .162, .247, .18],
  return:  [.765, .177, 1.6, .058, .175, .286, .18],
  rolled:  [.79, .130, .68, .039, .169, .226, .34],
  trough:  [.82, .155, 1.1, .051, .198, .245, .21],
  vial:    [.72, .185, .75, .080, .230, .248, .21],
  tip:     [.77, .165, .39, .055, .280, .165, .12],
  collar:  [.45, .307, .94, .155, .410, .307, .27],
} as const
type Resin = keyof typeof resin

// Surface polish is independent of the transmitted blur in the resin.
// [clearcoat, clearcoat roughness, reflection strength]
const polish: Partial<Record<Resin, readonly [number, number, number]>> = {
  optical: [.16, .135, .88], clear: [.16, .135, .90], rim: [.18, .125, 1],
  skirt: [.16, .135, .72], emboss: [.14, .15, .58],
  cup: [.12, .16, .30], satin: [.12, .16, .31], return: [.12, .16, .31],
  rolled: [.14, .145, .47], trough: [.12, .16, .30],
  tip: [.17, .18, 0], collar: [.19, .18, 0],
}

// Linear tray colours follow the authored Flex rack variants.
const solid = {
  graphite: [new Color(.009, .011, .016), .32, .00],
  black:    [0x16171b, .24, .00],
  ivory:    [0xf2f2ef, .31, .00],
  yellow:   [0xf9d62b, .23, .00],
  amber:    [0xffb702, .34, .00],
  lettering:[0xa76c04, .34, .00],
  gasket:   [0x2846bc, .46, .00],
  membrane: [0xe9e7de, .77, .00],
  inset:    [0x363d46, .39, .00],
  silver:   [0xb3b9c1, .31, .68],
  steel:    [0x8d959e, .25, .82],
  filter:   [0xf9f9f6, .77, .00],
  label:    [0xf2f3f5, .47, .00],
  seal:     [0xdadce0, .36, .19],
  orange:   [0xf48435, .30, .00],
  rack:     [0xe1e4ea, .38, .00],
} as const
const trays = {
  '20ul': new Color(.060, .439, .203),
  '50ul': new Color(.393, .130, .500),
  '200ul': new Color(.978, .780, .006),
  '1000ul': new Color(.057, .477, .799),
} as const
type Finish = Resin | keyof typeof solid | keyof typeof trays | 'lid' | 'lip'

// A name-only "pcr" or "deep" check misses several moulds, and admits a
// filter plate and a metal adapter. Match the families of the authored shells.
const frosted = new Set([
  'axygen_96_wellplate_500ul', 'costar_96_wellplate_2.2ml', 'eppendorf_96_wellplate_1000ul',
  'eppendorf_96_wellplate_2000ul', 'eppendorf_96_wellplate_2000ul_lobind',
  'eppendorf_96_wellplate_500ul', 'eppendorf_96_wellplate_500ul_lobind',
  'greiner_384_wellplate_240ul', 'nest_24_wellplate_10.4ml', 'nest_96_wellplate_2ml_deep',
  'thermoscientific_96_wellplate_800ul', 'thermoscientific_abgene_96_wellplate_1.2ml',
  'thermoscientificnunc_96_wellplate_1300ul', 'thermoscientificnunc_96_wellplate_2000ul',
  'usascientific_96_wellplate_2.4ml_deep',
])

// Each ID selects a pictured colourway. Other SKUs can share the same shape.
const darkWalls = new Set([
  'greiner_96_wellplate_340ul_chimney', 'ibidi_96_square_well_plate_300ul', 'nunc_384_wellplate_100ul',
])
const black = new Set([
  'black_96_well_microtiter_plate_lid', 'corning_96_wellplate_360ul_lid', 'ibidi_96_square_well_plate_300ul_lid',
  'corning_96_wellplate_360ul_flat', 'greiner_96_wellplate_382ul', 'milliplex_r_96_well_microtiter_plate',
  'smc_384_read_plate',
])
const frames = new Map<string, Finish>([
  ['appliedbiosystemsmicroamp_384_wellplate_40ul', 'ivory'], ['biorad_384_wellplate_50ul', 'ivory'],
  ['biorad_96_wellplate_200ul_pcr', 'ivory'], ['thermofisher_nunc_maxisorp_lockwell_elisa', 'ivory'],
  ['eppendorf_384_wellplate_45ul', 'yellow'], ['eppendorf_96_wellplate_150ul', 'yellow'],
])
function diffusingBody(id: string) {
  return frosted.has(id) || (id.endsWith('_filter') && !id.includes('ultracel')) ||
    id.includes('reservoir') || id.startsWith('vial-') || id === 'ev-cone'
}

function finishFor(id: string, node: string, source: string): Finish {
  if (id === 'lid') return 'lid'
  if (black.has(id) || darkWalls.has(id)) return 'black'
  if (id === 'base-ev-flex-96') return 'yellow'
  if (id.startsWith('opentrons_vacuum_manifold_') || id === 'corning_falcon_384_wellplate_130ul_flat' ||
    id === 'millipore_384_wellplate_100ul_filter') return 'ivory'
  if (id === 'opentrons_tough_pcr_auto_sealing_lid')
    return node.includes('UNDERSIDE') ? 'seal' : 'orange'
  if (id.endsWith('_lid')) return /RIBS|WALL|Ring/.test(node) ? 'lip' : 'lid'
  if (id.startsWith('tip-') || id === 'base-flex-96-tiprack' || /tiprack_\d+ul$/.test(id)) {
    if (source === 'Natural PP · body') return 'tip'
    if (source === 'Natural PP · satin ribbed collar') return 'collar'
    if (/^Filter/.test(source) || /^Filter/.test(node)) return 'filter'
    if (/^Flex_/.test(node)) return /LOD1\.?1$/.test(node) ? 'collar' : 'tip'
    if (/^tray/i.test(node)) {
      if (id.endsWith('_20ul')) return '20ul'
      if (id.endsWith('_50ul')) return '50ul'
      if (id.endsWith('_1000ul')) return '1000ul'
      return '200ul'
    }
    return /^print/i.test(node) ? 'label' : 'graphite'
  }
  if (id.startsWith('base-acrylic-')) return 'acrylic'
  if (id.startsWith('base-rack-')) return 'graphite'
  if (id.includes('_trash_')) return 'rack'
  if (id.startsWith('vial-')) return 'satin'
  if (id === 'ev-cone') return 'vial'
  if (id.startsWith('strip-')) return node.startsWith('Strip') ? 'skirt' : 'optical'
  if (id.includes('adapter') || id.includes('aluminum') || id.startsWith('base-') ||
      id.includes('vacuum') || id.includes('deck_riser') || id.includes('lid_absorbance')) {
    if (/LABEL|INSULATOR|COVER|Cover|Seam/.test(node)) return 'inset'
    if (/Fastener|Drive|SCREW|CONTACT/.test(node)) return 'steel'
    return 'silver'
  }
  // GLTFLoader replaces spaces on Object3D names. The raw name is also
  // preserved in userData. The lip, cup and bore have real geometry.
  if (amberFrame(id) && /^(Skirt|Mould|Relief|Peripheral)/.test(node))
    return /^Relief/.test(node) ? 'lettering' : 'amber'
  const frame = frames.get(id)
  if (frame && /^(Skirt|Mould|Relief)/.test(node)) return frame
  const hazy = diffusingBody(id)
  if (/^Relief/.test(node)) return 'emboss'
  if (/^Rolled/.test(node)) return hazy ? 'rolled' : 'rim'
  if (/^Skirt|^Peripheral|^Mould/.test(node)) return hazy ? 'return' : 'skirt'
  if (/^Bore/.test(node)) return id.includes('reservoir') ? 'trough' : hazy ? 'cup' : 'optical'
  return hazy ? 'satin' : 'clear'
}

// Some one-piece clay parts combine two different plastic surfaces. Separate
// their indices while retaining every triangle, original attribute and datum.
function region(id: string, name: string, mesh: Mesh, paint: (role: Finish) => MeshStandardMaterial) {
  const window = darkWalls.has(id) && /^(Bore|Common|Shared)/.test(name)
  const membrane = id.endsWith('_filter') && /^(Bore|Outer)/.test(name)
  const gasket = id.startsWith('opentrons_vacuum_manifold_collar_')
  const source = mesh.geometry
  if (!(window || membrane || gasket) || !source.index) return
  if (!source.boundingBox) source.computeBoundingBox()
  const box = source.boundingBox!
  const position = source.getAttribute('position')
  function selected(i: number) {
    const y = position.getY(i)
    if (!gasket) return y <= box.min.y + 1e-6
    // The inset ring sits on a ledge 7.45 mm below the outer rim.
    const x = position.getX(i), z = position.getZ(i)
    return y >= box.max.y - .007451 && y <= box.max.y - .000699 &&
      x > box.min.x + .00819 && x < box.max.x - .00819 &&
      z > box.min.z + .00699 && z < box.max.z - .00699
  }
  const mask: number[] = [], wall: number[] = []
  for (let i = 0; i < source.index.count; i += 3) {
    const a = source.index.getX(i), b = source.index.getX(i + 1), c = source.index.getX(i + 2)
    const dest = selected(a) && selected(b) && selected(c) ? mask : wall
    dest.push(a, b, c)
  }
  if (!mask.length || !wall.length) return
  function section(indices: number[]) {
    const geometry = new BufferGeometry()
    for (const [key, attr] of Object.entries(source.attributes)) geometry.setAttribute(key, attr)
    geometry.setIndex(indices)
    return geometry
  }
  const cap = mesh.clone(false)
  cap.name = mesh.name + (window ? '_window' : membrane ? '_membrane' : '_gasket')
  cap.userData.name = cap.name
  cap.geometry = section(mask)
  mesh.geometry = section(wall)
  cap.material = paint(window ? 'window' : membrane ? 'membrane' : 'gasket')
  cap.castShadow = cap.receiveShadow = !window
  return cap
}

/** Keep specular reflections tight on a diffusing body. Scatter a small
 * portion of the light from the lit plastic rather than tinting refraction. */
function physical(role: Resin, detail?: PolymerDetail) {
  const [transmission, roughness, mm, haze, edge, blur, highlight] = resin[role]
  const [clearcoat, clearcoatRoughness, gloss] = polish[role] ?? [.055, .195, 0]
  const material = new MeshPhysicalMaterial({
    color: 0xffffff, transmission, roughness, ior: 1.49, thickness: mm / 1000,
    clearcoat, clearcoatRoughness,
    envMapIntensity: 1,
  })
  const map = detail?.map
  material.customProgramCacheKey = () => map ? 'flex-mould-fine-v3' : 'flex-mould-v3'
  material.onBeforeCompile = shader => {
    shader.fragmentShader = softenDirectHighlights(shader.fragmentShader, 'polymer')
    shader.uniforms.mouldOptics = { value: new Vector4(haze, edge, blur, highlight) }
    if (map) {
      shader.uniforms.mouldNoise = { value: map }
      shader.uniforms.mouldStrength = detail.strength
      // Object-space grain follows the shell under movement. No authored UV
      // channel is required and all pieces borrow one existing powder tile.
      shader.vertexShader = 'varying vec3 mouldPosition;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nmouldPosition = position;')
      shader.fragmentShader = /* glsl */ `
        varying vec3 mouldPosition;
        uniform sampler2D mouldNoise;
        uniform float mouldStrength;
      ` + shader.fragmentShader.replace('#include <roughnessmap_fragment>', /* glsl */ `
        #include <roughnessmap_fragment>
        vec2 mouldUV = (mouldPosition.xy + vec2(.52, -.81) * mouldPosition.z) * 81.;
        float closeUp = (1. - smoothstep(.008, .036, length(fwidth(mouldUV)))) * mouldStrength;
        float grain = clamp((texture2D(mouldNoise, mouldUV).b - .502) * 7.97, -2., 2.);
        roughnessFactor = clamp(roughnessFactor + .016 * closeUp * grain, .065, .56);
      `)
    }
    shader.fragmentShader = 'uniform vec4 mouldOptics;\n' + shader.fragmentShader.replace(
      '#include <transmission_fragment>', /* glsl */ `
        vec3 mouldDiffuse = totalDiffuse;
        float reflectionBlur = material.roughness;
        material.roughness = max(reflectionBlur, mouldOptics.z);
        #include <transmission_fragment>
        material.roughness = reflectionBlur;
        vec3 eyeM = normalize(vViewPosition);
        float grazingM = 1. - saturate(dot(normal, eyeM));
        float fogM = mouldOptics.x + mouldOptics.y * pow(grazingM, 1.65);
        // The transmission pass sees the illuminated insert without the
        // mould intercepting light on the way in. Roll off the brightest
        // transmitted whites. A saturated liquid alone should not trigger it.
        float whiteM = min(min(totalDiffuse.r, totalDiffuse.g), totalDiffuse.b);
        float excessM = max(whiteM - .55, 0.);
        totalDiffuse *= (.55 + .33 * excessM / (.33 + excessM)) / (.55 + excessM);
        totalDiffuse = mix(totalDiffuse, mouldDiffuse, fogM);
        totalSpecular += vec3(mouldOptics.w * .32 * pow(grazingM, 2.5));
      `)
  }
  if (gloss) addMouldGloss(material, gloss)
  return material
}

function finish(role: Finish, detail?: PolymerDetail, rackBase = false) {
  if (role === 'lid' || role === 'lip') return coatPlastic(new MeshStandardMaterial(), role, detail)
  if (Object.hasOwn(resin, role)) return physical(role as Resin, detail)
  if (rackBase || Object.hasOwn(trays, role)) {
    const paint = new MeshStandardMaterial({ color: rackBase ? solid.graphite[0] : trays[role as keyof typeof trays] })
    finishTipRack(paint, rackBase ? 'base' : 'tray')
    return paint
  }
  const [color, roughness, metalness] = solid[role as keyof typeof solid]
  return new MeshStandardMaterial({ color, roughness, metalness })
}

/** Apply once per individual template, before composing shared bases and
 * inserts. The caller owns the template and the shared detail map. */
export function applyLabwareFinish(
  root: Object3D, id: string, detail?: PolymerDetail | boolean, illuminate?: ReturnType<typeof mouldSurfaces>,
) {
  const finishes = new Map<Finish, MeshStandardMaterial>()
  function material(role: Finish) {
    let paint = finishes.get(role)
    if (!paint) {
      const rackBase = role === 'graphite' && !id.startsWith('base-rack-')
      paint = finish(role, typeof detail === 'object' ? detail : undefined, rackBase)
      if (role === 'silver' && thermalAdapter(id)) machinedAlloy(paint)
      paint.name = 'Flex mould / ' + role
      finishes.set(role, paint)
    }
    return paint
  }
  const split = new Map<Mesh, Mesh>()
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh) || mesh.userData.replayLiquid) return
    const name = mesh.userData.name ?? mesh.name
    const role = finishFor(id, name, mesh.material.name)
    const paint = material(role)
    const extra = region(id, name, mesh, material)
    if (extra) split.set(mesh, extra)
    if (role === 'tip') mesh.geometry = tipExterior(mesh.geometry)
    mesh.material = paint
    mesh.renderOrder = paint.transparent ? 1 : 0
    mesh.castShadow = mesh.receiveShadow = !(paint.transparent || paint instanceof MeshPhysicalMaterial)
  })
  for (const [mesh, part] of split) mesh.parent!.add(part)
  illuminate?.(root, id, diffusingBody(id))
}
