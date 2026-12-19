import geometry from '../../../data/kinematics/anchors.json' with { type: 'json' }
import fit from '../../../data/visual/tip-fit.json' with { type: 'json' }
import hw from '../data/hardware.ts'
import { minus, plus, type Point } from './gripper.ts'
import { t } from '../../i18n.ts'
import type { Assembly } from '../runtime/assembly.ts'
import type { WareGeometry } from '../geometry/ware.ts'
import { rackIndex, rackWell, storeRack, type Inventory, type TipEntity, type Vacancies } from './tipInventory.ts'
import type { Difference } from '../timeline/clip.ts'
export { rackIndex, type Vacancies } from './tipInventory.ts'

export type Side = 'left' | 'right'
type Mouth = { name:string; mouth:Point; active:boolean }
export type PositionReference = 'primary' | 'instrumentCenter' | 'layoutCenter' | 'xCenter' | 'yCenter'
export type Nozzles = Record<PositionReference,Point> & { mouths: Mouth[]; overlap: number; rise: number }

// 10.1.0 state/labware.py and state/motion.py: the recorded point already
// includes the requested offset. Only the mesh anchor changes here.
export function wellReference(definition: WareGeometry['definition']): PositionReference {
  const {parameters, wells, ordering}=definition
  if(!Array.isArray(parameters?.quirks) || !parameters.quirks.includes('centerMultichannelOnWells'))return 'primary'
  const count=Object.keys(wells??{}).length
  if(count===1 || count>=96)return 'layoutCenter'
  if(count>1 && Array.isArray(ordering) && ordering.length){
    if(ordering.every(column=>Array.isArray(column) && column.length===1))return 'yCenter'
    if(ordering.length===1)return 'xCenter'
  }
  return 'primary'
}
type Match = Mouth & {
  /** -1 means no seat in this rack. Virtual shells are never inventory. */
  index: number
  entity?: TipEntity
  appearance:'normal' | 'ghost' | 'extra' | 'conflict'
}
export type TipGroup = {
  rack: string
  matches: readonly Match[]
  length: number
  fall: number
}

const { gantry, carriage } = hw.mounts
export const stageOrigin = plus(gantry, carriage)
export type NozzleLayout = Readonly<{
  style?: string
  primaryNozzle?: string
  end?: string
  backLeftNozzle?: string
  frontRightNozzle?: string
}>
export function toolGeometry(layout: {assembly:Assembly}, side: Side, options?: NozzleLayout): Nozzles {
  const model = layout.assembly[side]?.part
  const def = geometry.parts[model as keyof typeof geometry.parts]
  const origin = plus(stageOrigin, hw.mounts[side])
  if (!def || def.kind !== 'pipette') return {
    primary:origin,instrumentCenter:origin,layoutCenter:origin,xCenter:origin,yCenter:origin,
    mouths:[],overlap:0,rise:0,
  }
  const marks = def.anchors as Record<string, number[]>
  const primary = marks[options?.primaryNozzle ?? 'A1']
  const sites=Object.entries(marks).filter(([name])=>/^[A-H]\d+$/.test(name))
  if (!sites.some(([,v])=>v===primary)) throw Error(t('缺少喷嘴锚点','Unknown nozzle anchor'))
  function enabled(v:number[]):boolean {
    switch (options?.style ?? 'ALL') {
      case 'ALL': return true
      case 'SINGLE': return v === primary
      case 'ROW': return v[1] === primary[1]
      case 'COLUMN': return v[0] === primary[0]
      // Some saved App records use a named partial column. Engine records
      // generally describe the same visual subset with two corners.
      case 'PARTIAL_COLUMN': {
        const end = marks[options?.end ?? 'H1']
        return !!end && sites.length===8 && v[1]>=Math.min(end[1],primary[1]) && v[1]<=Math.max(end[1],primary[1])
      }
      case 'QUADRANT': {
        const a = marks[options?.backLeftNozzle??''], b = marks[options?.frontRightNozzle??'']
        return !!a && !!b && v[0] >= a[0] && v[0] <= b[0] && v[1] <= a[1] && v[1] >= b[1]
      }
      default: throw Error(t('未知的喷嘴布局','Unknown nozzle layout'))
    }
  }
  if (!enabled(primary)) throw Error(t('无对应喷嘴','Missing nozzle geometry'))
  // nozzle_manager.py: the active rectangle is independent of visible tips.
  // Single-axis centres start at its back-left corner, not the primary nozzle.
  const bounds=(points:number[][])=>{
    const xs=points.map(v=>v[0]), ys=points.map(v=>v[1])
    const left=Math.min(...xs), back=Math.max(...ys)
    const x=(left+Math.max(...xs))/2, y=(back+Math.min(...ys))/2
    return {left,back,x,y}
  }
  const all=sites.map(([,v])=>v)
  const full=bounds(all), active=bounds(all.filter(enabled))
  const anchor=(x:number,y:number)=>plus(origin,[x,y,primary[2]])
  const { visualTipOverlapMm: overlap, ejectorRestHeightMm } = fit.pipettes[def.id as keyof typeof fit.pipettes]
  return {
    primary: plus(origin, primary),
    instrumentCenter:anchor(full.x,full.y),
    layoutCenter:anchor(active.x,active.y),
    xCenter:anchor(active.x,active.back),
    yCenter:anchor(active.left,active.y),
    mouths: sites.map(([name,v]) => ({name,mouth:plus(v,[0,0,overlap]),active:enabled(v)})),
    overlap, rise: Math.max(0, overlap - ejectorRestHeightMm),
  }
}

// Only match anchors of the recorded rack. Never look for another target.
function projection(rack:WareGeometry,side:Side,nozzle:Nozzles,well:string) {
  const key=rack.part as keyof typeof fit.tips
  if(!Object.hasOwn(fit.tips,key))throw Error(t('没有匹配的吸头模型','Missing tip mesh'))
  const seat=hw.seatsMm[rackIndex(well)]
  const origin = plus(stageOrigin, hw.mounts[side])
  const root = plus(minus(nozzle.primary, origin), [0,0,nozzle.overlap])
  const indexOf=(mouth:Point)=>{
    const location = plus(seat, minus(mouth, root))
    return hw.seatsMm.findIndex(s=>Math.hypot(s[0]-location[0],s[1]-location[1])<1e-5)
  }
  return {seat,indexOf,length:fit.tips[key].lengthMm-nozzle.overlap}
}

function difference(code:string,rack:string,name:string,index:number,detail:string,detailEn:string):Difference {
  return {code,subject:rack+' · '+(index<0?'—':rackWell(index))+' / '+name,detail,detailEn,evidence:'inferred'}
}

export function displayTips(rack:WareGeometry,side:Side,nozzle:Nozzles,well:string,frame?:Inventory) {
  const {seat,indexOf,length}=projection(rack,side,nozzle,well)
  const slots=frame?.inventory.get(rack.id)?.slice()
  if(frame && !slots)throw Error(t('缺少枪头盒库存','Missing rack inventory'))
  const matches:Match[]=[],differences:Difference[]=[]
  for(const site of nozzle.mouths) {
    const index=indexOf(site.mouth)
    const entity=slots?.[index] ?? undefined
    if(!site.active && !entity)continue
    let appearance:Match['appearance']='normal'
    if(!site.active) {
      appearance='extra'
      differences.push(difference('tip-extra',rack.id,site.name,index,'未启用位置重合，推定额外带出','Inactive overlap, possible extra tip'))
    } else if(index<0 || (slots && !entity)) {
      appearance='ghost'
      differences.push(index<0
        ? difference('tip-outside',rack.id,site.name,index,'架外位置，显示虚影','Outside rack, virtual tip')
        : difference('tip-empty',rack.id,site.name,index,'来源为空，显示虚影','Empty source, virtual tip'))
    }
    if(slots && entity)slots[index]=null
    matches.push({...site,index,appearance,entity})
  }
  const group:TipGroup={rack:rack.id,matches,length,fall:0}
  return {group,seat,differences,stock:frame&&slots?storeRack(frame,rack.id,slots):undefined}
}

/** Returns project the actual carried identities onto the new target. A
 * different layout or a red preview cannot produce a new physical entity. */
export function returnTips(frame:Inventory,rack:WareGeometry,side:Side,nozzle:Nozzles,well:string,held:TipGroup) {
  const {seat,indexOf}=projection(rack,side,nozzle,well)
  const slots=frame.inventory.get(rack.id)?.slice()
  if(!slots)throw Error(t('缺少枪头盒库存','Missing rack inventory'))
  const differences:Difference[]=[]
  const preview=held.matches.map(item=>{
    if(!item.entity)return item
    const target=indexOf(item.mouth)
    if(target>=0 && !slots[target]) {
      slots[target]={id:item.entity.id,state:'used',source:'returned'}
      return item
    }
    differences.push(target<0
      ? difference('return-outside',rack.id,item.name,target,'归还位置在架外，返回件退场','Return outside rack, incoming tip retired')
      : difference('return-occupied',rack.id,item.name,target,'归还位置已占用，保留原件','Occupied return, original kept'))
    return {...item,appearance:'conflict' as const}
  })
  return {seat,differences,stock:storeRack(frame,rack.id,slots),preview}
}

export function updateVacancies(old: Vacancies, rack: string, indices: number[], empty: boolean) {
  const change = new Set(old.get(rack))
  for (const index of indices) empty ? change.add(index) : change.delete(index)
  return new Map(old).set(rack,change)
}
