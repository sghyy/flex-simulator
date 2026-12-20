import { Color, FrontSide, Mesh, MeshStandardMaterial, type Object3D } from 'three'

// Visual roles only. Keep the source geometry, texture ownership, transforms and
// instance indices intact. Unknown finishes (especially metals and prints) pass through.
const film = {
  tip:    [1,    0],
  collar: [1.52, .06],
  tray:   [3.25, .08],
  well:   [2.65, .025],
  rim:    [3.6, .04],
  lid:    [ .57,-.06],
  lip:    [1.8,-.01],
  formed: [3.1, .03],
} as const
export type Polymer = keyof typeof film
export const plastic = {
  color: '#a1bac0', opacity: .22, roughness: .215, reflection: 1.1,
  edge: .82, power: 2.6, milk: .05,
}

export function polymerRole(key: string, m: MeshStandardMaterial): Polymer | undefined {
  const name = m.name
  if (key.startsWith('tip-')) {
    if (name === 'Natural PP · body') return 'tip'
    if (name === 'Natural PP · satin ribbed collar') return 'collar'
    return
  }
  if (key === 'lid' && name === 'Lid.Clear') return 'lid'
  if (!key.startsWith('ware-') || m.map || m.metalnessMap || m.roughnessMap || m.normalMap ||
      m.metalness > .2 || m.color.getHSL({h:0,s:0,l:0}).l < .45) return
  if (name === 'FLEX_LID_CLEAR_CENTER') return 'lid'
  if (/^FLEX_LID_CLEAR_(EDGE|FORMED_EDGE)$/.test(name)) return 'lip'
  if (!/wellplate|reservoir/.test(key)) return
  if (name === 'R09_CLEAR_MOLDED_WELL_LIP') return 'rim'
  if (/^MAT_(LABWARE|WELL)_PP_R06_(clear_flat_well|clear_well_wall|thin_pp_pcr_well)$/.test(name) ||
      name === 'FLEX_PP_CAVITY' || name === 'FLEX_POLYMER_SATIN') return 'well'
  if (/^MAT_(LABWARE|WELL)_PP_R06($|_milky_deep_well$|_polycarbonate_frame$)/.test(name) ||
      /^FLEX_PP_MOLDED_(IVORY|BASE)$/.test(name)) return 'tray'
  if (/^MAT_LABWARE_(BODY|SKIRT)$/.test(name)) return key.includes('reservoir') ? 'tray' : 'formed'
}

// Thin mouldings use the existing environment lighting. The rim only changes
// coverage, so carried parts still fade to zero and inspection stays see-through.
export function coatPlastic(m: MeshStandardMaterial, role: Polymer, look = plastic) {
  const [thickness, frost] = film[role]
  m.color.set(look.color).lerp(white, look.milk)
  m.side = FrontSide
  m.metalness = 0
  m.roughness = Math.max(.06,look.roughness + frost)
  m.envMapIntensity = look.reflection
  m.transparent = true
  m.depthWrite = false
  m.opacity = Math.min(.92, look.opacity * thickness)
  m.onBeforeCompile = shader => {
    shader.uniforms.plasticEdge = {value:look.edge}
    shader.uniforms.plasticFalloff = {value:look.power}
    shader.uniforms.plasticWall = {value:role === 'tray' || role === 'well' || role === 'formed' ? 1 : 0}
    shader.uniforms.plasticTube = {value:role === 'tip' || role === 'collar' ? 1 : 0}
    shader.fragmentShader = 'uniform float plasticEdge, plasticFalloff, plasticWall, plasticTube;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
        float grazing = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
        float upper = smoothstep(0.62, 0.98, dot(normal,viewMatrix[1].xyz));
        float edge = plasticEdge * pow(grazing, plasticFalloff);
        diffuseColor.a = min(.97, diffuseColor.a * (1.0 + mix(2.35, .48, plasticWall) * edge + plasticWall * upper * .50));
        outgoingLight *= mix(1.0, .66 + .21 * upper, plasticWall);
        // Dense tube arrays otherwise merge into the bright deck. Retain
        // specular reflections but reduce diffuse scatter at grazing angles.
        outgoingLight -= plasticTube * totalDiffuse * (0.22 + 0.33 * grazing);
        #include <opaque_fragment>
      `)
  }
  m.customProgramCacheKey = () => 'flex-polymer-v1'
  return m
}

const white = new Color(0xffffff)

/** Run once on the GLB template, after any per-asset AO assignment. Copies
 * share a finish only when they also shared the source material and its maps. */
export function applyPolymers(root: Object3D, key: string) {
  const copies = new Map<MeshStandardMaterial, MeshStandardMaterial>()
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) return
    const source = mesh.material
    const role = polymerRole(key, source)
    if (!role) return
    let material = copies.get(source)
    if (!material) {
      material = coatPlastic(new MeshStandardMaterial().copy(source), role)
      copies.set(source, material)
    }
    mesh.material = material
    mesh.castShadow = mesh.receiveShadow = false
    // Transparent shells and tips precede covers, then the front window.
    mesh.renderOrder = role === 'lid' || role === 'lip' ? 1 : 0
  })
}
