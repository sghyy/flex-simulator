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
type Lookup = (id:string)=>{ part?:string; geometry?:WareGeometry }|undefined
type Well = Readonly<{x:number;y:number;z:number;depth:number}>
type Shape = Pick<WareGeometry,'name'|'min'|'max'|'grip'> & {wells:ReadonlyMap<string,Well>}
type SpaceEntry = Readonly<{part?:string; geometry?:Shape}>
const point=(x:number,y:number,z:number):PointMm=>Object.freeze([x,y,z] as const)
const copy=(p?:PointMm)=>p&&point(p[0],p[1],p[2])
const finite=(n:unknown):n is number=>Number.isFinite(n)
function wellFacts(x:unknown,y:unknown,z:unknown,depth:unknown):Well|undefined{
  if(finite(x)&&finite(y)&&finite(z)&&finite(depth)&&depth>=0)return {x,y,z,depth}
}

/** Capture only spatial facts. A recording shares this index across all
 * sample times without retaining its source JSON or motion track. */
export function spaceIndex(ids:Iterable<string>,lookup:Lookup):ReadonlyMap<string,SpaceEntry>{
  const index=new Map<string,SpaceEntry>()
  for(const id of ids){
    const record=lookup(id)
    if(!record)continue
    const {part,geometry}=record
    if(!geometry){index.set(id,{part});continue}
    const wells=new Map<string,Well>()
    for(const [name,well] of Object.entries<Well>(geometry.definition.wells??{})){
      const facts=well&&wellFacts(well.x,well.y,well.z,well.depth)
      if(facts)wells.set(name,facts)
    }
    index.set(id,{part,geometry:{name:geometry.name,min:point(...geometry.min),
      max:point(...geometry.max),grip:point(...geometry.grip),wells}})
  }
  return index
}

/** Read-only, robot-local millimetres, Z up. Never publish a mutable branch
 * or model/mesh object. A retained snapshot stays at its own sample time. */
export function spatialSnapshot(tree:InstanceTree,source:Lookup|ReadonlyMap<string,SpaceEntry>) {
  const index=typeof source==='function'?spaceIndex(tree.snapshot().keys(),source):source
  function getInstance(id:string){
    const node=tree.getInstance(id)
    if(!node)return
    const def=index.get(id)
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
    const record=tree.getInstance(id)&&index.get(id)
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
    const w=shape?.wells.get(name)??(row&&wellFacts(row[1],row[2],row[3],row[4]))
    if(!w)return
    const {x,y,z,depth}=w
    const bottom=at(id,[x,y,z]),top=at(id,[x,y,z+depth])
    if(bottom&&top)return Object.freeze({name,bottom,top,depth})
  }
  return Object.freeze({getInstance,getWorldPose,getLocalPose,getBounds,getAnchor,getWell,
    getParent:(id:string)=>tree.getParent(id),
    getChildren:(id:string)=>Object.freeze(tree.getChildren(id)),
    ids:()=>Object.freeze([...tree.snapshot().keys()])})
}
export type SpatialSnapshot=ReturnType<typeof spatialSnapshot>
