import type { ReplayWare } from './layout.ts'
import type { LiquidTrack } from './liquidTypes.ts'
import type { AnalysisCommand } from './types.ts'
import { liquidHeight } from '../geometry/liquid.ts'
import type { Point } from '../motion/gripper.ts'
import type { Difference } from '../timeline/clip.ts'

export type ProjectedPoint = {point:Point; estimated:boolean}
export const recordedPoint=(p:any):Point|undefined=>
  [p?.x,p?.y,p?.z].every(Number.isFinite)?[p.x,p.y,p.z]:undefined

export function note(code:string,c:AnalysisCommand,detail:string,detailEn:string):Difference {
  return {code,subject:[c.params.labwareId,c.params.wellName].filter(Boolean).join(' · ')||c.commandType,
    evidence:'inferred',severity:'info',detail,detailEn}
}

/** Analysis coordinates are in mm. Recorded endpoints already have deck and
 * manual offsets. This resolver is only for missing points and tracking paths. */
export function resolveLocation(c:AnalysisCommand, ware:ReplayWare|undefined, place:Point|undefined,
  loc:any, liquids:LiquidTrack|undefined, progress:number):ProjectedPoint|undefined {
  const name=c.params.wellName
  const w=ware?.definition.wells?.[name]
  if(!loc||!place||!ware||!w)return
  const offset=loc.offset??{}
  const origin=loc.origin??'bottom'
  let height=0,estimated=false
  if(origin==='top')height=w.depth
  else if(origin==='center')height=w.depth/2
  else if(origin==='meniscus'){
    const after=loc.volumeOffset==='operationVolume'
    const fraction=after?1:progress
    const v=liquids?.sample(c.index,fraction).wells.get(ware.id)?.get(name)
    if(!v)return
    const n=liquids?.change(c.index)?.wells.filter(well=>name===well).length??1
    const delta=typeof loc.volumeOffset==='number'?loc.volumeOffset*n:0
    const scale=liquidHeight(ware,name,v.volume+delta)
    if(!scale)return
    height=scale.height
    estimated=scale.estimated||v.estimated
  }else if(origin!=='bottom')return
  const point:Point=[place[0]+w.x+(offset.x??0),place[1]+w.y+(offset.y??0),
    place[2]+w.z+height+(offset.z??0)]
  return point.every(Number.isFinite)?{point,estimated}:undefined
}
