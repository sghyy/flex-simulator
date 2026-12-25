import type { Preparation } from './preparation.ts'
import { transferStrategy } from './semantics.ts'
import { createActions, type Transfer, type WellTarget } from '../motion/actions.ts'
import { t } from '../../i18n.ts'
import { checkReferences, checkDestination } from './continuity.ts'
import { decodeMount, type ReplayLayout } from './layout.ts'
import { shuttleCarrier } from './modules.ts'
import type { AnalysisCommand } from './types.ts'
import { fluidTime } from './fluidTime.ts'
import type { LiquidTrack } from './liquidTypes.ts'
import { note, recordedPoint, resolveLocation } from './locations.ts'
import { caption } from '../timeline/clip.ts'

// In-place strokes occupy time but must never trigger a second alignment.
const wells = new Set(['moveToWell','aspirate','dispense','pressureDispense','blowout'])
const positions = new Set([...wells,'robot/moveTo','moveToCoordinates','moveToAddressableArea',
  'moveToAddressableAreaForDropTip','moveRelative'])

// Keep all field selection in the adapter. Motion receives physical mounts,
// mm vectors and typed targets, never a source params/result object.
function target(p:AnalysisCommand['params']) {
  return {pipetteId:p.pipetteId,labwareId:p.labwareId,wellName:p.wellName,
    speed:p.speed,forceDirect:p.forceDirect,minimumZHeight:p.minimumZHeight}
}

function pointMm(value:unknown){
  const point=recordedPoint(value)
  if(!point)throw Error(t('缺少三维终点','Missing XYZ endpoint'))
  return point
}

function transferTarget(layout:ReplayLayout,c:AnalysisCommand):Transfer {
  const {params:p,result}=c
  const via=transferStrategy(p.strategy)?.via
  if(!via)throw Error(t('缺少或未知转移策略','Missing or unknown transfer strategy')+' · '+p.labwareId+' · strategy')
  return {
    id:p.labwareId,via,mount:decodeMount(layout,p.newLocation),offsetId:result.offsetId,
    pickUpMm:p.pickUpOffset==null?undefined:pointMm(p.pickUpOffset),
    dropMm:p.dropOffset==null?undefined:pointMm(p.dropOffset),
  }
}

/** The file adapter knows command names, never curve shapes, mesh transforms or timing. */
export function createMotionTrack(layout:ReplayLayout,liquids?:LiquidTrack) {
  const actions=createActions(layout)
  const {translate,byAxis,transfer,park,shuttle,reader,pickup,drop,jaw,sideOf,configure,
    vacancies,refreshPlacement,open,closed}=actions
  let ordinal=0
  function annotate(c:AnalysisCommand,code:string,zh:string,en:string){
    actions.annotate({...caption('diagnostic',zh,en),differences:[note(code,c,zh,en)]})
  }
  function resolve(c:AnalysisCommand,location:any,progress=0){
    const id=c.params.labwareId
    return resolveLocation(c,layout.wares.get(id),actions.positionOf(id),location,liquids,progress)
  }
  function probe(c:AnalysisCommand){
    const p:WellTarget=target(c.params)
    const center=recordedPoint(c.result.position)??resolve(c,c.params.wellLocation)?.point
    if(!center)throw Error('Missing probe position')
    const base=actions.positionOf(p.labwareId),well=layout.wares.get(p.labwareId)?.definition.wells?.[p.wellName]
    const z=c.result.z_position
    const measured=Number.isFinite(z)&&z>=0&&z<=well?.depth
    if(!measured){
      if(z===null)annotate(c,'probe-not-detected','未检出液面','No liquid detected')
      else annotate(c,'probe-illustration','探测高度为示意','Illustrative probe height')
    }
    const low=base && Number.isFinite(well?.z)&&well.depth>0 ?
      base[2]+well.z+(measured?z:Math.min(1,well.depth)):center[2]
    actions.probe(p,center,low,!measured)
  }
  function tracking(c:AnalysisCommand,stroke:NonNullable<ReturnType<typeof fluidTime>>){
    const p:WellTarget=target(c.params)
    const from=resolve(c,c.params.trackFromLocation)
    let to=resolve(c,c.params.trackToLocation)
    const recorded=recordedPoint(c.result.position)
    // Preserve a distinct recorded end when the surface is only an estimate.
    // A repeat of the initial point contains no evidence of tracking.
    if(recorded&&from&&(!to||to.estimated)&&recorded.some((v,i)=>Math.abs(v-from.point[i])>1e-5))
      to={point:recorded,estimated:false}
    // The virtual mover can return its previous position. Prefer the two
    // explicit references over a stale single endpoint. Do not turn an
    // unknown meniscus into an offset relative to the probe animation floor.
    if(from && to && stroke.delay<stroke.duration) {
      if(from.estimated||to.estimated)annotate(c,'tracking-estimated','液面轨迹为推算','Estimated liquid path')
      actions.trackStroke(p,from.point,to.point,stroke.duration,stroke.delay,stroke.caption)
    }else{
      annotate(c,'tracking-unresolved','跟踪信息不足，仅显示已知位置','Tracking incomplete · known position only')
      const point=from?.point??recorded??to?.point
      if(point)translate(p,sideOf(p),point,undefined,'well')
      actions.hold(stroke.duration,stroke.caption)
    }
  }
  function compile(c:AnalysisCommand) {
    const {commandType:type,params:p,result:r}=c
    if(type==='liquidProbe'||type==='tryLiquidProbe')probe(c)
    else if(type==='touchTip')actions.touch({...target(p),radius:p.radius,mmFromEdge:p.mmFromEdge},pointMm(r.position))
    else if (positions.has(type)) {
      // 10.1.0 state/motion.py: area destinations refer to a centre. The
      // recorded endpoint already includes any alternating placement offset.
      const anchor=type==='moveToAddressableAreaForDropTip'
        ? (p.ignoreTipConfiguration===undefined || p.ignoreTipConfiguration ? 'instrumentCenter':'layoutCenter')
        : type==='moveToAddressableArea'?'instrumentCenter':wells.has(type)?'well':'primary'
      let point=recordedPoint(r.position)
      if(wells.has(type)&&!point){
        const source=resolve(c,p.wellLocation)
        if(source){
          point=source.point
          if(source.estimated)annotate(c,'height-estimated','液面高度为推算','Estimated liquid height')
        }else if(p.wellLocation?.origin==='meniscus'){
          annotate(c,'height-unknown','缺少液面高度，保留原位','Unknown surface · holding position')
          return true
        }
      }
      const dest=r.position??p.destination??p.coordinates
      const relative=type==='moveRelative'?{axis:p.axis,distance:p.distance}:undefined
      const tool=target(p)
      translate(tool,type==='robot/moveTo'?p.mount:sideOf(tool),
        point??(dest==null?undefined:pointMm(dest)),relative,anchor)
    }
    else if(type==='home'){
      // Conditional home does not record a branch outcome. For a continuous
      // display with known axis positions, keep the existing pose.
      if (p.skipIfMountPositionOk) { actions.forgetLocation(); return true }
      park('home',p.axes)
      if(p.axes?.includes('extensionJaw') && layout.assembly.extension)jaw(open)
    } else if(type==='retractAxis')park('retract',[p.axis])
    else if(type==='robot/moveAxesTo'||type==='robot/moveAxesRelative')byAxis(p.axis_map,p.critical_point,type==='robot/moveAxesRelative',p.speed>0?p.speed:undefined)
    else if(type==='robot/openGripperJaw'||type==='robot/closeGripperJaw')
      jaw(type==='robot/openGripperJaw'?open:closed)
    else if(type==='moveLabware')transfer(transferTarget(layout,c))
    else if(type==='unsafe/flexStacker/manualRetrieve'){
      // A manual handoff is a visibility/parent change for the recorded group.
      // Do not run the automated shuttle clip or manufacture a carrier.
      if(!r.labwareId || !layout.wares.has(r.labwareId) || layout.moduleParts.get(p.moduleId)!=='stacker')
        throw Error('Missing stacker handoff identity')
      actions.manualRetrieve(shuttleCarrier(c),p.moduleId)
    }
    else if(type==='flexStacker/retrieve'||type==='flexStacker/store')shuttle(shuttleCarrier(c),p.moduleId,type==='flexStacker/store',p.strategy==='manual')
    else if(type==='thermocycler/openLid'||type==='thermocycler/closeLid')park('home')
    else if(type==='absorbanceReader/openLid'||type==='absorbanceReader/closeLid')reader(p.moduleId,type.endsWith('/openLid'))
    else if(type==='configureNozzleLayout'){
      const {style,primaryNozzle,end,backLeftNozzle,frontRightNozzle}=p.configurationParams??{}
      configure(sideOf({pipetteId:p.pipetteId}),{style,primaryNozzle,end,backLeftNozzle,frontRightNozzle})
    } else if(type==='pickUpTip')pickup(target(p))
    else if(type==='dropTip'||type==='dropTipInPlace'||type==='unsafe/dropTipInPlace'){
      drop(target(p),type!=='dropTip',recordedPoint(r.position))
      // OT3API.tip_drop_moves uses Axis.by_mount (Z), default false.
      if(p.homeAfter===true && !type.startsWith('unsafe/')) park('home',[sideOf(target(p))+'Z'])
    } else if(type==='setTipState'){
      vacancies(p.labwareId,p.wellNames,p.tipWellState,c.index??ordinal-1)
    } else if(type==='reloadLabware'){
      refreshPlacement(p.labwareId,r.offsetId)
    } else if (r.pipetteRetracted && [
      'heaterShaker/openLabwareLatch', 'heaterShaker/closeLabwareLatch',
      'heaterShaker/setAndWaitForShakeSpeed', 'heaterShaker/setShakeSpeed',
    ].includes(type)) park('retract')
    else return false
    return true
  }

  function checkpoint() {
    const previous=ordinal, restore=actions.checkpoint()
    return ()=>{ordinal=previous;restore()}
  }
  function decode(c:AnalysisCommand,start:number, preparation?:Preparation) {
    const undo=checkpoint()
    try {
      actions.begin(start)
      const incoming=layout.arrivals.get(c.index??ordinal)
      if(incoming)actions.introduce(incoming.map(({id,location,offsetId,stored})=>({
        id,mount:decodeMount(layout,location),offsetId,stored,
      })))
      // A fixture has no rack seats. Keep the recorded drop endpoint and
      // display the falling tips through the ordinary non-rack animation.
      if(c.commandType==='dropTip' && layout.legacyTrash && c.params.labwareId===layout.legacyTrash)
        c={...c,params:{...c.params,labwareId:undefined,wellName:undefined}}
      checkReferences(c,layout,actions.objects())
      ordinal++
      const stroke=fluidTime(c)
      if(stroke&&c.commandType.endsWith('WhileTracking')){
        tracking(c,stroke)
        return actions.finish()?.duration??0
      }
      if(preparation==='implicit'){
        const top=resolve(c,{origin:'top'})
        if(top){
          const p=target(c.params)
          translate({...p,forceDirect:false},sideOf(p),top.point,undefined,'well')
        }
      }
      // The hardware duration isn't in analysis data. Preserve an event
      // at the actual boundary without inventing a plunger velocity.
      if(preparation==='explicit'||preparation==='implicit')
        actions.annotate(caption('prepare','活塞准备','Plunger preparation'))
      const moved=compile(c)
      if(preparation==='pickup')actions.annotate(caption('prepare','活塞准备','Plunger preparation'))
      if(c.commandType==='moveLabware')checkDestination(c,layout,actions.objects())
      if(stroke) actions.hold(stroke.duration,stroke.caption)
      return moved||stroke?actions.finish()?.duration??0:undefined
    }catch(error){undo();throw error}
  }
  function finishRun(start:number) {
    actions.begin(start)
    park('home')
    return actions.finish()?.duration??0
  }
  return {finishRun,decode, sample:actions.sample, checkpoint, clip:actions.finish}
}
