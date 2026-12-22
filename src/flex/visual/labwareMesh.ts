import { Group, InstancedMesh, Matrix4, Mesh, SkinnedMesh, type Material, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { LabwareModel } from '../geometry/labwareLibrary.ts'

/** Immutable moulds export a named mesh for each bore, lip and cup. Batch
 * siblings in the same local frame only after separating optical windows.
 * The parent transform and the independent datum tree remain untouched. */
export function batchMould(root: Group) {
  const sets = new Map<Object3D, Map<Material, Mesh[]>>()
  root.traverse(child => {
    if (!(child instanceof Mesh)) return
    child.layers.set(1)
    const parent = child.parent
    if (!parent || child instanceof InstancedMesh || child instanceof SkinnedMesh || Array.isArray(child.material) ||
        child.geometry.groups.length || !child.geometry.index) return
    child.updateMatrix()
    if (!child.matrix.equals(identity)) return
    let batches = sets.get(parent)
    if (!batches) sets.set(parent, batches = new Map())
    let group = batches.get(child.material)
    if (!group) batches.set(child.material, group = [])
    group.push(child)
  })
  for (const [parent, batches] of sets) {
    for (const [paint, meshes] of batches) {
      if (meshes.length < 2) continue
      const merged = mergeGeometries(meshes.map(m => m.geometry))
      if (!merged) continue
      const first = meshes[0]
      first.geometry = merged
      first.name = 'shell.' + paint.name
      for (let i = 1; i < meshes.length; i++) parent.remove(meshes[i])
    }
  }
}

const identity = new Matrix4()

/** Visual pieces share buffers, but never a parent or a mutable pose. Offsets
 * are all relative to the assembly, including kits whose base is inset. */
export function mountMould(model: LabwareModel, files: ReadonlyMap<string, Group>) {
  const result = new Group()
  function add(part: LabwareModel['base'], slot?: string) {
    const source = files.get(part.file)
    if (!source) throw new Error('Missing labware component ' + part.file)
    const copy = source.clone()
    const [x, y, z] = part.at
    copy.position.set(x * .001, z * .001, -y * .001)
    if (slot) copy.userData.insert = slot
    result.add(copy)
  }
  add(model.base)
  for (const item of model.inserts) add(item, item.slot)
  return result
}
