import { latest, type ModuleKey } from '../motion/modules.ts'
import type { Cue } from './cue.ts'

// Display time only. Never infer measured temperatures, change the movie
// duration or generate steps for profiles whose trajectory isn't recorded.
const ambient = 23
type Ramp = { at: number; end: number; from: number; to: number; active: boolean }
function temperature(ramp: Ramp | undefined, ms: number) {
  if (!ramp) return ambient
  if (ms >= ramp.end) return ramp.to
  return ramp.from + (ramp.to - ramp.from) * (ms - ramp.at) / (ramp.end - ramp.at)
}

export function thermalDisplay(id: string, keys: readonly ModuleKey[], cues: readonly Cue[]) {
  const ramps: Ramp[] = []
  const waits = new Map<number, number>()
  for (const cue of cues) {
    if (!cue.issue && cue.command.params.moduleId === id &&
        /\/(waitForTemperature|waitForBlockTemperature)$/.test(cue.command.commandType))
      waits.set(cue.start, cue.end)
  }
  let previous: number | null | undefined
  for (const key of keys) {
    const { at, targetTemperature: target } = key
    const last = ramps.at(-1)
    // A displayed wait is already part of the movie. Finish that ramp by
    // the recorded boundary even when its illustrative duration is short.
    const end = waits.get(at)
    if (end !== undefined && last?.active) last.end = Math.min(last.end, end)
    if (target === previous || target === undefined) continue
    const from = temperature(last, at), to = target ?? ambient
    const duration = Math.abs(to - from) * (target === null ? 250 : 100)
    ramps.push({ at, end: at + duration, from, to, active: target !== null })
    previous = target
  }
  return (ms: number) => {
    const ramp = latest(ramps, ms)
    const value = temperature(ramp, ms)
    const changing = !!ramp && ms < ramp.end
    const target = ramp?.active ? ramp.to : undefined
    const digits = target === undefined ? undefined : Math.round(value)
    return { value, target, changing, digits }
  }
}

export type ThermalReading = ReturnType<ReturnType<typeof thermalDisplay>>
export function thermalLamp(kind: string, reading: ThermalReading) {
  const { value, target, changing } = reading
  if (kind === 'heater') {
    // The heater-shaker has no blue cooling indication. The residual
    // hot-surface signal remains after deactivation while the block cools.
    if (target !== undefined && changing && target > value) return 'heating'
    return value > 49 ? 'hot' : 'idle'
  }
  if (target === undefined || target === ambient) return 'idle'
  if (target < ambient) return changing ? 'cooling' : 'cold'
  return changing ? 'heating' : 'hot'
}
