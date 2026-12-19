import { createActions } from '../motion/actions.ts'
import { checkReferences, checkDestination } from './continuity.ts'
import type { ReplayLayout } from './layout.ts'
import { shuttleCarrier } from './modules.ts'
import type { AnalysisCommand } from './types.ts'
import { fluidTime } from './fluidTime.ts'
import type { LiquidTrack } from './liquidTypes.ts'
import { note, recordedPoint, resolveLocation } from './locations.ts'
import { caption } from '../timeline/clip.ts'

// In-place strokes occupy time but must never trigger a second alignment.
const wells = new Set(['moveToWell','aspirate','dispense','blowout'])
const positions = new Set([...wells,'robot/moveTo','moveToCoordinates','moveToAddressableArea',
  'moveToAddressableAreaForDropTip','moveRelative'])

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
    const p=c.params as Parameters<typeof actions.probe>[0]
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
    const p=c.params as Parameters<typeof actions.trackStroke>[0]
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
      if(point)translate(p,sideOf(p),{x:point[0],y:point[1],z:point[2]},false,'well')
      actions.hold(stroke.duration,stroke.caption)
    }
  }
  function compile(c:AnalysisCommand) {
    const {commandType:type,params:p,result:r}=c
    if(type==='liquidProbe'||type==='tryLiquidProbe')probe(c)
    else if(type==='touchTip')actions.touch(p as Parameters<typeof actions.touch>[0],r.position)
    else if (positions.has(type)) {
      // 10.1.0 state/motion.py: area destinations refer to a centre. The
      // recorded endpoint already includes any alternating placement offset.
      const anchor=type==='moveToAddressableAreaForDropTip'
        ? (p.ignoreTipConfiguration===undefined || p.ignoreTipConfiguration ? 'instrumentCenter':'layoutCenter')
        : type==='moveToAddressableArea'?'instrumentCenter':wells.has(type)?'well':'primary'
      let point=r.position
      if(wells.has(type)&&!recordedPoint(point)){
        const source=resolve(c,p.wellLocation)
        if(source){
          const [x,y,z]=source.point
          point={x,y,z}
          if(source.estimated)annotate(c,'height-estimated','液面高度为推算','Estimated liquid height')
        }else if(p.wellLocation?.origin==='meniscus'){
          annotate(c,'height-unknown','缺少液面高度，保留原位','Unknown surface · holding position')
          return true
        }
      }
      translate(p,type==='robot/moveTo'?p.mount:sideOf(p as {pipetteId:string}),point,type==='moveRelative',anchor)
    }
    else if(type==='home'){
      // Conditional home does not record a branch outcome. For a continuous
      // display with known axis positions, keep the existing pose.
      if (p.skipIfMountPositionOk) return true
      park('home',p.axes)
      if(p.axes?.includes('extensionJaw') && layout.assembly.extension)jaw(open)
    } else if(type==='retractAxis')park('retract',[p.axis])
    else if(type==='robot/moveAxesTo'||type==='robot/moveAxesRelative')byAxis(p.axis_map,p.critical_point,type==='robot/moveAxesRelative',p.speed>0?p.speed:undefined)
    else if(type==='robot/openGripperJaw'||type==='robot/closeGripperJaw')
      jaw(type==='robot/openGripperJaw'?open:closed)
    else if(type==='moveLabware')transfer(p as Parameters<typeof transfer>[0],r.offsetId)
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
      configure(sideOf({pipetteId:p.pipetteId}),p.configurationParams)
    } else if(type==='pickUpTip')pickup(p as Parameters<typeof pickup>[0])
    else if(type==='dropTip'||type==='dropTipInPlace'||type==='unsafe/dropTipInPlace')drop(p as Parameters<typeof drop>[0],type!=='dropTip',r.position)
    else if(type==='setTipState'){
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
  function decode(c:AnalysisCommand,start:number) {
    const undo=checkpoint()
    try {
      actions.begin(start,c.index??ordinal)
      checkReferences(c,layout,actions.objects())
      ordinal++
      const stroke=fluidTime(c)
      if(stroke&&c.commandType.endsWith('WhileTracking')){
        tracking(c,stroke)
        return actions.finish()?.duration??0
      }
      const moved=compile(c)
      if(c.commandType==='moveLabware')checkDestination(c,layout,actions.objects())
      if(stroke) actions.hold(stroke.duration,stroke.caption)
      return moved||stroke?actions.finish()?.duration??0:undefined
    }catch(error){undo();throw error}
  }
  return {decode, sample:actions.sample, checkpoint, clip:actions.finish}
}
