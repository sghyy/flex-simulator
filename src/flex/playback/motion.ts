import { createActions } from '../motion/actions.ts'
import type { ReplayLayout } from './layout.ts'
import { shuttleCarrier } from './modules.ts'
import type { AnalysisCommand } from './types.ts'
import { fluidTime } from './fluidTime.ts'

// In-place strokes occupy time but must never trigger a second alignment.
const wells = new Set(['moveToWell','aspirate','dispense','blowout',
  'aspirateWhileTracking','dispenseWhileTracking','liquidProbe','tryLiquidProbe'])
const positions = new Set([...wells,'robot/moveTo','moveToCoordinates','moveToAddressableArea',
  'moveToAddressableAreaForDropTip','moveRelative'])

/** The file adapter knows command names, never curve shapes, mesh transforms or timing. */
export function createMotionTrack(layout:ReplayLayout) {
  const actions=createActions(layout)
  const {translate,byAxis,transfer,park,shuttle,reader,pickup,drop,jaw,sideOf,configure,
    vacancies,refreshPlacement,open,closed}=actions
  let ordinal=0
  function compile(c:AnalysisCommand) {
    const {commandType:type,params:p,result:r}=c
    if(type==='touchTip')actions.touch(p as Parameters<typeof actions.touch>[0],r.position)
    else if (positions.has(type)) {
      // 10.1.0 state/motion.py: area destinations refer to a centre. The
      // recorded endpoint already includes any alternating placement offset.
      const anchor=type==='moveToAddressableAreaForDropTip'
        ? (p.ignoreTipConfiguration===undefined || p.ignoreTipConfiguration ? 'instrumentCenter':'layoutCenter')
        : type==='moveToAddressableArea'?'instrumentCenter':wells.has(type)?'well':'primary'
      translate(p,type==='robot/moveTo'?p.mount:sideOf(p as {pipetteId:string}),r.position,type==='moveRelative',anchor)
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
      transfer({labwareId:shuttleCarrier(c),newLocation:{moduleId:p.moduleId},strategy:'manual'})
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
      ordinal++
      const moved=compile(c)
      const stroke=fluidTime(c)
      if(stroke) actions.hold(stroke.duration,stroke.caption)
      return moved||stroke?actions.finish()?.duration??0:undefined
    }catch(error){undo();throw error}
  }
  return {decode, sample:actions.sample, checkpoint, clip:actions.finish}
}
