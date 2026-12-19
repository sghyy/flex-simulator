import type { AnalysisCommand } from './types.ts'
import type { Cue } from './cue.ts'

/** Interpret recording dialects once, before handing off to motion or presentation. */
export function transferStrategy(value: unknown) {
  switch(value) {
    case 'usingGripper': return {via:'gripper',pause:false} as const
    case 'manualMoveWithPause': return {via:'manual',pause:true} as const
    case 'manualMoveWithoutPause': return {via:'manual',pause:false} as const
  }
}
const name=(v: unknown)=>typeof v==='string' && v ? v : undefined
export const commandMessage=(c:AnalysisCommand)=>name(c.params.message)

export function recordedDelay(c: AnalysisCommand) {
  if (c.commandType !== 'waitForDuration' || !Number.isFinite(c.params.seconds) || c.params.seconds < 0) return
  return Object.freeze({seconds: c.params.seconds as number, message: commandMessage(c)})
}

/** Only an explicit request for human participation creates a clock stop. */
export function interventionKind(c: AnalysisCommand) {
  switch (c.commandType) {
    case 'pause':
    case 'waitForResume': return 'pause'
    case 'moveLabware': return transferStrategy(c.params.strategy)?.pause ? 'move' : undefined
    case 'flexStacker/fill': return c.params.strategy === 'manualWithPause' ? 'fill' : undefined
    case 'flexStacker/empty': return c.params.strategy === 'manualWithPause' ? 'empty' : undefined
  }
}

export function commandTerms({command:{id,key,params:p,result:r},issue}:Cue):unknown[]{
  return [id,key,p.moduleId,p.labwareId,p.pipetteId,p.wellName,p.loadName,
    p.location?.slotName,p.newLocation?.slotName,p.liquidId,r.moduleId,r.pipetteId,r.labwareId,issue]
}

export function describeCommand({commandType:kind,params:p,result:r}:AnalysisCommand){
  const transfer=transferStrategy(p.strategy)
  const gripper=transfer?.via==='gripper' || kind.includes('GripperJaw')
  const ids=[p.labwareId,r.labwareId,p.moduleId,r.moduleId,p.pipetteId,r.pipetteId,
    p.location?.moduleId,p.newLocation?.moduleId,p.location?.labwareId,p.newLocation?.labwareId]
    .filter((v):v is string=>!!name(v))
  return {ids:[...new Set(ids)],gripper,well:name(p.wellName),via:transfer?.via,
    conditional:!!p.skipIfMountPositionOk,actor:name(p.pipetteId)??name(p.moduleId)}
}

export function inspectorSubjects({command}:Cue) {
  const {ids,gripper}=describeCommand(command)
  if(gripper)ids.push('夹爪')
  if(!ids.length)ids.push(/^set(RailLights|StatusBar)/.test(command.commandType)?'灯光':'主机')
  return ids
}
