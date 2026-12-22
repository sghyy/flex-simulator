// Frozen classifier for compatibility assertions against retired asset names.
import { Mesh, MeshStandardMaterial, type Object3D } from 'three'
import { coatPlastic, finishRole, type Polymer, type PolymerDetail } from '../../src/flex/geometry/polymerFinish.ts'
import { tipExterior } from '../../src/flex/geometry/tipExterior.ts'

// Visual roles only. Keep the source geometry, texture ownership, transforms and
// instance indices intact. Unknown finishes (especially metals and prints) pass through.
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

/** Run once on the GLB template, after any per-asset AO assignment. Copies
 * share a finish only when they also shared the source material and its maps. */
export function applyPolymers(root: Object3D, key: string, detail?: PolymerDetail) {
  const copies = new Map<MeshStandardMaterial, MeshStandardMaterial>()
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) return
    const source = mesh.material
    const role = polymerRole(key, source)
    if (!role) return
    let material = copies.get(source)
    if (!material) {
      material = coatPlastic(new MeshStandardMaterial().copy(source), finishRole(role, key), detail)
      copies.set(source, material)
    }
    if (role === 'tip') mesh.geometry = tipExterior(mesh.geometry)
    mesh.material = material
    mesh.castShadow = mesh.receiveShadow = false
    // Transparent shells and tips precede covers, then the front window.
    mesh.renderOrder = role === 'lid' || role === 'lip' ? 1 : 0
  })
}
