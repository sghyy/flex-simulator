import { Box3, InstancedMesh, Mesh, Vector3, type Object3D } from 'three'
import type { PointMm } from '../geometry/shape.ts'

export type WorldTarget = Readonly<{ x:number; y:number; z:number }>

/** Project one currently visible owner. Use the file's local geometry for
 * wares; hardware without a declared point gets its own visible mesh centre.
 * A carried object, nested insert or temporary effect must not move that centre. */
export function worldTarget(root:Object3D, owner:Object3D, owners:ReadonlySet<Object3D>, local?:PointMm):WorldTarget|undefined {
  let connected=false
  for(let node:Object3D|null=owner;node;node=node.parent){
    if(!node.visible)return
    if(node===root)connected=true
  }
  if(!connected)return

  const bounds=local?undefined:new Box3()
  const part=new Box3()
  function visit(node:Object3D):boolean {
    if(!node.visible || node.userData.replayLiquid || node.userData.screen || node.name==='replay-tips')return false
    if(node!==owner && (node.userData.instance || owners.has(node)))return false
    if(node instanceof Mesh && (!(node instanceof InstancedMesh)||node.count>0)){
      const materials=Array.isArray(node.material)?node.material:[node.material]
      if(materials.some(m=>m.visible && (!m.transparent||m.opacity>0))){
        if(!bounds)return true
        const source=node instanceof InstancedMesh?node:node.geometry
        if(!source.boundingBox)source.computeBoundingBox()
        if(source.boundingBox)bounds.union(part.copy(source.boundingBox).applyMatrix4(node.matrixWorld))
      }
    }
    return node.children.some(visit)
  }

  // localToWorld refreshes the owner's ancestors itself. The hardware path
  // additionally needs the current transforms of the movable descendants.
  if(bounds)owner.updateWorldMatrix(true,true)
  const shown=visit(owner)
  const p=new Vector3()
  if(local && shown)owner.localToWorld(p.set(local[0]/1000,local[2]/1000,-local[1]/1000))
  else if(bounds && !bounds.isEmpty())bounds.getCenter(p)
  else return
  const {x,y,z}=p
  if([x,y,z].every(Number.isFinite))return Object.freeze({x,y,z})
}

// Coarse visual occluders for equipment with no recorded bounds. Ignore glass,
// tiny parts and nested items, which have their own timeline geometry.
export function equipmentBounds(installed:ReadonlyMap<string,Object3D>) {
  const boxes:Box3[] = []
  const extent=new Vector3(), box=new Box3()
  function collect(node:Object3D) {
    if (!node.visible || node.userData.replayLiquid || node.userData.instance) return
    if (node instanceof Mesh && !(node instanceof InstancedMesh)) {
      const materials=Array.isArray(node.material)?node.material:[node.material]
      if (!materials.some(m=>m.visible && !m.transparent && !m.transmission)) return
      const g=node.geometry
      if (!g.boundingBox) g.computeBoundingBox()
      if (g.boundingBox) {
        box.copy(g.boundingBox).applyMatrix4(node.matrixWorld).getSize(extent)
        if (extent.y>.035 && extent.x>.018 && extent.z>.018) boxes.push(box.clone().expandByScalar(-.004))
      }
    }
    node.children.forEach(collect)
  }
  for (const group of installed.values()) {
    if (!group.visible || !/^(temperature|shaker|magnetic|cycler|reader|stacker|vacuum|grip|single\d+|eight\d+|head\d+)$/.test(group.name)) continue
    group.updateWorldMatrix(true,true)
    group.children.forEach(collect)
  }
  return boxes
}
