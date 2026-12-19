import type { InstanceTree } from './instances.ts'
import type { WareGeometry } from '../geometry/ware.ts'
import type { PointMm } from '../geometry/shape.ts'
import spatial from '../data/spatial.json' with {type:'json'}

type Catalog = {
  size:number[]
  grip?:{centerMm:number[]}
  wells:(string|number)[][]
}
const catalog:Record<string,Catalog>=spatial.definitions
type SpaceEntry = { part?:string; geometry?:WareGeometry }
type Lookup = (id:string)=>SpaceEntry|undefined
const point=(x:number,y:number,z:number):PointMm=>Object.freeze([x,y,z] as const)
const copy=(p?:PointMm)=>p&&point(p[0],p[1],p[2])

/** Read-only, robot-local millimetres, Z up. Never publish a mutable branch
 * or model/mesh object. A retained snapshot stays at its own sample time. */
export function spatialSnapshot(tree:InstanceTree,lookup:Lookup) {
  function getInstance(id:string){
    const node=tree.getInstance(id)
    if(!node)return
    const def=lookup(id)
    return Object.freeze({id,part:def?.part,name:def?.geometry?.name??def?.part,
      parent:tree.getParent(id),slot:node.slot,held:!!node.held,offDeck:node.offDeck,
      position:node.offDeck?undefined:copy(node.position)})
  }
  function getWorldPose(id:string){
    return tree.getInstance(id)?.offDeck?undefined:copy(tree.getWorldPose(id))
  }
  function getLocalPose(id:string){
    return tree.getInstance(id)?.offDeck?undefined:copy(tree.getLocalPose(id))
  }
  function at(id:string,local:readonly number[]){
    const v=getWorldPose(id)
    if(v&&local.length===3&&local.every(Number.isFinite))
      return point(v[0]+local[0],v[1]+local[1],v[2]+local[2])
  }
  function facts(id:string){
    const record=lookup(id)
    // Never replace a file's geometry with the geometry of its optional GLB.
    return {shape:record?.geometry,stock:!record?.geometry&&record?.part&&Object.hasOwn(catalog,record.part)
      ?catalog[record.part]:undefined}
  }
  function getBounds(id:string){
    const {shape,stock}=facts(id)
    const min=at(id,shape?.min??[0,0,0])
    const max=at(id,shape?.max??stock?.size??[])
    if(!min||!max||max.every((n,i)=>n===min[i]))return
    const center=point((min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2)
    return Object.freeze({min,max,center})
  }
  function getAnchor(id:string,name?:string){
    if(!name)return copy(tree.getAnchor(id))
    if(!getWorldPose(id))return
    if(name==='grip'){
      const {shape,stock}=facts(id)
      return at(id,shape?.grip??stock?.grip?.centerMm??[])
    }
    return copy(tree.getAnchor(id+'/'+name))
  }
  function getWell(id:string,name:string){
    const {shape,stock}=facts(id)
    const row=stock?.wells.find(w=>w[0]===name)
    const declared=shape?.definition.wells
    const w=declared&&Object.hasOwn(declared,name)?declared[name]:undefined
    const x=w?.x??row?.[1],y=w?.y??row?.[2],z=w?.z??row?.[3],depth=w?.depth??row?.[4]
    if(![x,y,z,depth].every(Number.isFinite)||depth<0)return
    const bottom=at(id,[x,y,z]),top=at(id,[x,y,z+depth])
    if(bottom&&top)return Object.freeze({name,bottom,top,depth})
  }
  return Object.freeze({getInstance,getWorldPose,getLocalPose,getBounds,getAnchor,getWell,
    getParent:(id:string)=>tree.getParent(id),
    getChildren:(id:string)=>Object.freeze(tree.getChildren(id)),
    ids:()=>Object.freeze([...tree.snapshot().keys()])})
}
export type SpatialSnapshot=ReturnType<typeof spatialSnapshot>
