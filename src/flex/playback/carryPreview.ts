import { Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial } from 'three'
import type { CarryPreview } from '../motion/carryDifference.ts'
import type { Point } from '../motion/gripper.ts'
import type { SurfaceLayers } from '../visual/surfaceLayers.ts'

type GroupList = ReadonlyMap<string, {node: Group}>

// Never clone a live object hierarchy or replace shared GLB materials. Flatten
// the visible branch into mesh transforms relative to the moving item's origin.
// A transfer's child membership and rack instance masks are constant throughout.
function makeCopies(root: Group, original: Group, preview: CarryPreview['preview'], layers: SurfaceLayers) {
  original.updateWorldMatrix(true, true)
  const inverse = root.matrixWorld.clone().invert()
  const world = new Matrix4().multiplyMatrices(inverse, original.matrixWorld)
  const fromOrigin = new Matrix4().makeTranslation(
    -world.elements[12], -world.elements[13], -world.elements[14],
  ).multiply(inverse)
  const meshes: Mesh[] = []
  original.traverseVisible(node => {
    if (node instanceof Mesh && !node.userData.replayLiquid && (Array.isArray(node.material) ?
        node.material.some(m => m.visible) : node.material.visible)) meshes.push(node)
  })

  const copies: Group[] = []
  const materials: MeshBasicMaterial[] = []
  function make(name: string, wireframe: boolean, at?: Point) {
    const group = new Group()
    group.name = name
    const material = new MeshBasicMaterial({
      color: wireframe ? 0xff3627 : 0xd6ebff, wireframe, transparent:true, depthWrite:false, toneMapped:false,
    })
    materials.push(material)
    for (const mesh of meshes) {
      const copy = mesh instanceof InstancedMesh
        ? new InstancedMesh(mesh.geometry, material, mesh.count)
        : new Mesh(mesh.geometry, material)
      if (copy instanceof InstancedMesh) copy.instanceMatrix.copy((mesh as InstancedMesh).instanceMatrix)
      copy.layers.mask = mesh.layers.mask
      copy.matrixAutoUpdate = false
      copy.matrix.multiplyMatrices(fromOrigin, mesh.matrixWorld)
      group.add(copy)
    }
    if (at) position(group, at)
    root.add(group)
    copies.push(group)
    return {group,material}
  }
  const ghost = make('carry-outline',true)
  const source = preview.source && make('carry-source',false,preview.source)
  const target = preview.destination && make('carry-target',false,preview.destination)
  layers.conceal(meshes)
  return {
    preview,
    update(frame: CarryPreview) {
      position(ghost.group,frame.wire)
      ghost.material.opacity = 0.62*(1-frame.fade)
      if (source) source.material.opacity = 0.32*(1-frame.fade)
      if (target) {
        target.group.visible = frame.showTarget
        target.material.opacity = 0.36+0.64*frame.fade
      }
    },
    dispose() {
      layers.conceal()
      for (const group of copies) {
        group.removeFromParent()
        for (const child of group.children) if (child instanceof InstancedMesh) child.dispose()
      }
      for (const material of materials) material.dispose()
    },
  }
}

function position(group: Group, [x,y,z]: Point) {
  group.position.set(x/1000,z/1000,-y/1000)
  // Frozen local matrices still need fresh world transforms on direct seeks.
  for (const child of group.children) child.matrixWorldNeedsUpdate = true
}

export function carryProjection(root: Group, nodes: GroupList, layers: SurfaceLayers) {
  let active: ReturnType<typeof makeCopies> | undefined
  return (frame?: CarryPreview) => {
    if (active?.preview !== frame?.preview) {
      active?.dispose()
      const node = frame && nodes.get(frame.preview.id)?.node
      active = frame && node ? makeCopies(root,node,frame.preview,layers) : undefined
    }
    if (frame) active?.update(frame)
  }
}
