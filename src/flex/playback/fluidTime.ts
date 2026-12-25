import type { AnalysisCommand } from './types.ts'
import { timing } from '../motion/timing.ts'
import { caption } from '../timeline/clip.ts'

const labels = {
  aspirate:caption('aspirate','吸液','Aspirate'),
  dispense:caption('dispense','排液','Dispense'),
  air:caption('air','空气间隔','Air gap'),
  blowout:caption('blowout','吹出','Blow out'),
}
const types = new Map([
  ['aspirate',labels.aspirate],['aspirateInPlace',labels.aspirate],['aspirateWhileTracking',labels.aspirate],
  ['dispense',labels.dispense],['pressureDispense',labels.dispense],['dispenseInPlace',labels.dispense],['dispenseWhileTracking',labels.dispense],
  ['airGapInPlace',labels.air],['blowout',labels.blowout],['blowOutInPlace',labels.blowout],
  ['unsafe/blowOutInPlace',labels.blowout],
])

function valid(n:unknown):n is number {return typeof n==='number' && Number.isFinite(n) && n>=0}
export function fluidVolume(command:AnalysisCommand):number|undefined {
  const {params,result}=command
  return valid(result.volume)?result.volume:valid(params.volume)?params.volume:undefined
}

/** Offline visual duration. The analyzed flow rate is already scaled per channel. */
export function fluidTime(command:AnalysisCommand) {
  const name=types.get(command.commandType)
  if(!name)return
  const volume=fluidVolume(command), rate=command.params.flowRate
  const ms=volume!==undefined && valid(rate) && rate>0 ? volume/rate*1000 : NaN
  const estimated=!(ms>0 && Number.isSafeInteger(Math.round(ms)))
  const duration=estimated?timing.state:ms
  const caption=estimated?{...name,label:name.label+' · 估时',en:name.en+' · estimated'}:name
  const delay=command.params.movement_delay
  return {duration,caption,estimated,delay:valid(delay)?delay*1000:0}
}
