import { transferStrategy } from './semantics.ts'
import { t } from '../../i18n.ts'
import { labels } from '../runtime/assembly.ts'
import type { Branches, Placement } from '../runtime/instances.ts'
import type { ReplayLayout } from './layout.ts'
import type { AnalysisCommand } from './types.ts'

const isId=(value:unknown):value is string=>typeof value==='string' && !!value.trim()
const isObject=(value:unknown):value is Record<string,any>=>
  !!value && typeof value==='object' && !Array.isArray(value)
const namedTargets=new Set(['moveToWell','pickUpTip','dropTip','aspirate','dispense','pressureDispense','blowout',
  'liquidProbe','tryLiquidProbe','touchTip','aspirateWhileTracking','dispenseWhileTracking'])

// Check only information consumed by this display. Optional outcome traces
// corroborate a transfer, but older saved recordings need not provide them.
export function structuralIssue(c: AnalysisCommand, raw:unknown, declared:Set<string>) {
  if(!isObject(raw) || typeof raw.commandType!=='string' ||
    !isObject(c.params) || !isObject(c.result) || raw.params===null)
    return t('命令记录损坏','Malformed step')
  const {commandType:type,params:p,result:r}=c
  if(type==='loadLabware'||type==='loadLid'||type==='loadLidStack'){
    const ids=type==='loadLidStack'?r.labwareIds:[r.labwareId??p.labwareId]
    const stackId=r.stackLabwareId??p.stackLabwareId
    // The engine can declare a hidden, empty stack before moving it into view.
    // Its root is a real identity even though there are no individual lids yet.
    const emptyRoot=type==='loadLidStack' && p.quantity===0 && isId(stackId) &&
      p.location==='systemLocation' && (r.location===undefined || r.location==='systemLocation')
    if(!Array.isArray(ids)||(!ids.length&&!emptyRoot)||!ids.every(isId))
      return t('缺少耗材标识','Missing object identity')
    for(const id of stackId?[stackId,...ids]:ids){
      if(declared.has(id))return t('重复登记耗材','Duplicate object')+' · '+id
      declared.add(id)
    }
  }
  if(type==='moveLabware'){
    if(!isId(p.labwareId))return t('缺少转移对象','Missing transfer identity')
    if(!transferStrategy(p.strategy))
      return t('转移方式缺失或未知','Missing or unknown transfer strategy')
    const loc=p.newLocation
    if(!isId(loc)&&(!isObject(loc)||['moduleId','labwareId','slotName','addressableAreaName']
      .filter(k=>isId(loc[k])).length!==1))
      return t('缺少有效的转移目标','Invalid transfer destination')
    for(const v of [p.pickUpOffset,p.dropOffset])if(v!=null && ![v.x,v.y,v.z].every(Number.isFinite))
      return t('转移偏移量无效','Invalid transfer offset')
  }
  // Old coordinate-only previews may omit both fields together. Never fall
  // back to the previous well if only half a named reference survives.
  if(namedTargets.has(type)&&(type==='moveToWell'||p.labwareId!==undefined||p.wellName!==undefined||raw.status)
    &&(!isId(p.labwareId)||!isId(p.wellName)))return t('缺少目标耗材或孔位','Incomplete well reference')
  if(type==='loadLiquid'&&(!isId(p.labwareId)||!isId(p.liquidId)||!isObject(p.volumeByWell)||
    Object.values(p.volumeByWell).some(v=>!Number.isFinite(v)||v<0)))
    return t('液体声明不完整','Incomplete liquid declaration')
}

function checkOccupancy(objects:Branches,id:string,at:Placement,opening=false) {
  if(at.offDeck || (!at.parentId&&!at.slot))return
  for(const [other,node] of objects){
    // The opening frame includes several declarations. Blame the later one.
    if(other===id){if(opening)break;continue}
    if(node.offDeck)continue
    if(at.parentId ? at.parentId===node.parentId : !node.parentId && node.slot===at.slot)
      throw Error(t('挂载位置已占用','Occupied attachment')+' · '+(at.parentId??at.slot)+' · '+other)
  }
}

function support(layout:ReplayLayout,objects:Branches,id?:string,slot?:string){
  if(!id)return slot??t('甲板外','Off deck')
  const mount=layout.modules.get(id),part=layout.moduleParts.get(id)
  if(mount&&part)return mount+' '+t(labels[part]??'模块',part==='cycler'?'Thermocycler':'module')
  const owner=objects.get(id)
  const where=owner?.slot?.replace(/\++$/,'')??(owner?.offDeck?t('甲板外','Off deck'):'')
  return (where+' '+t('承载物','support')+' '+id.slice(0,8)).trim()
}

function checkChain(layout:ReplayLayout,objects:Branches,id:string,sequence:unknown,source:boolean) {
  if(sequence==null)return
  const reason=source?t('转移起点与当前挂载不符','Transfer source contradicts current placement'):
    t('转移目标与记录不符','Transfer destination contradicts record')
  if(!Array.isArray(sequence))throw Error(reason)
  let node=objects.get(id)
  for(const item of sequence){
    if(!node||!isObject(item))throw Error(reason+' · '+id)
    const slot=node.slot?.replace(/\++$/,'')
    const area=item.addressableAreaName
    const contradiction=(item.kind==='onLabware' && (!isId(item.labwareId)||node.parentId!==item.labwareId)) ||
      (item.kind==='onModule' && (!isId(item.moduleId)||node.parentId!==item.moduleId)) ||
      (item.kind==='notOnDeck' && !node.offDeck) ||
      (item.kind==='onAddressableArea' && /^[A-D][1-4]$/.test(area) && (slot!==area || node.offDeck))
    if(contradiction){
      const actual=support(layout,objects,node.parentId,slot)
      const expected=support(layout,objects,item.labwareId??item.moduleId,area)
      throw Error(reason+' · '+t('当前 ','Current ')+actual+' · '+t('记录 ','Recorded ')+expected)
    }
    if(item.kind==='onLabware')node=objects.get(item.labwareId)
  }
}

export function checkReferences(c:AnalysisCommand,layout:ReplayLayout,objects:Branches){
  const {commandType:type,params:p,result:r}=c
  for(const {id,stored} of layout.arrivals.get(c.index)??[])
    if(!stored)checkOccupancy(objects,id,objects.get(id)!)
  if(type==='loadLabware'||type==='loadLid'||type==='loadLidStack') {
    const ids=type==='loadLidStack'?[r.stackLabwareId??p.stackLabwareId,...r.labwareIds]:[r.labwareId??p.labwareId]
    for(const id of ids)if(id && layout.initial.has(id))checkOccupancy(layout.initial,id,layout.initial.get(id)!,true)
    if(type!=='loadLidStack')checkChain(layout,objects,ids[0],r.locationSequence,false)
    return
  }
  const id=p.labwareId
  if(id===undefined||type.startsWith('flexStacker/')||type.startsWith('unsafe/'))return
  const at=objects.get(id)
  if(!at||(layout.wares.get(id)?.declaredAt??0)>c.index)
    throw Error(t('未找到当前耗材','Missing current labware')+' · '+id)
  if(type==='moveLabware'){
    checkChain(layout,objects,id,r.originLocationSequence,true)
    return
  }
  if(at.offDeck && type!=='loadLiquid' && type!=='setTipState' && type!=='reloadLabware')
    throw Error(t('操作对象已离场','Object is off deck')+' · '+id)
  const wells=layout.wares.get(id)?.definition.wells
  if(wells){
    const names=type==='loadLiquid'?Object.keys(p.volumeByWell):p.wellName?[p.wellName]:[]
    for(const name of names)if(!Object.hasOwn(wells,name))
      throw Error(t('未找到目标孔','Unknown well')+' · '+id+' · '+name)
  }
}

export function checkDestination(c:AnalysisCommand,layout:ReplayLayout,objects:Branches){
  const id=c.params.labwareId
  checkOccupancy(objects,id,objects.get(id)!)
  checkChain(layout,objects,id,c.result.immediateDestinationLocationSequence,false)
}
