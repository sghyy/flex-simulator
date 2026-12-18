import { CommandError } from '../engine/errors.ts'
import type { SimulationClock, Task } from './clock.ts'
import type { Device, Devices } from '../runtime/devices.ts'

/** Timeline of virtual display values. Durations describe the UI, not a physical model. */
export type Indicator = Readonly<{ value: number; holdMs: number; kind: 'block'|'power'|'pressure'|'off'; vent?: boolean }>
export const indicatorCommands = [
  'thermocycler/startRunExtendedProfile', 'vacuumModule/startRunProfile',
  'vacuumModule/startSetVacuumPower', 'vacuumModule/startSetVacuumPressure', 'vacuumModule/stopVacuum',
] as const
type Timeline = {
  frames: readonly Indicator[]
  repetitions: number
  duration: number
  task: Task
  clock: SimulationClock
  shown: number
}
const transitionMs = 1500
export class Indicators {
  private active = new Map<Device,Timeline>()
  cancel(device: Device) {
    const current = this.active.get(device)
    if (current) current.clock.cancel(current.task.id)
    this.active.delete(device)
  }
  reconcile() {
    for (const d of this.active.keys()) if (!d.valid) this.cancel(d)
  }
  prepare(device: Device, commandType: string, steps: readonly Indicator[] | undefined, count = 1) {
    const block = commandType.startsWith('thermocycler/')
    if (block ? device.part !== 'cycler' : !device.part.startsWith('vacuum'))
      throw new CommandError('WrongModuleTypeError')
    if (commandType === 'vacuumModule/stopVacuum') return () => { this.cancel(device); return undefined }
    if (!Array.isArray(steps) || !steps.length || !Number.isSafeInteger(count) || count < 1)
      throw new CommandError('InvalidDisplayProfile')
    const frames: Indicator[] = steps.map(step => {
      if (!step || !Number.isFinite(step.value) || !Number.isFinite(step.holdMs) || step.holdMs < 0 ||
        (block ? step.kind !== 'block' : !['power','pressure','off'].includes(step.kind)) ||
        (step.vent != null && typeof step.vent !== 'boolean')) throw new CommandError('InvalidDisplayProfile')
      return Object.freeze({...step})
    })
    const duration = frames.reduce((time,frame) => time + frame.holdMs + transitionMs,0)
    if (!Number.isFinite(duration * count) || duration * count > Number.MAX_SAFE_INTEGER)
      throw new CommandError('InvalidDuration')
    if (block && device.state.temperatureStatus === 'changing') throw new CommandError('ModuleBusy')
    return (devices: Devices, clock: SimulationClock, runId?: string) => {
      const id = clock.create(duration * count, runId)
      this.cancel(device)
      this.active.set(device,{frames, repetitions:count, duration, task:clock.task(id)!, clock, shown:-1})
      this.sample(devices)
      return id
    }
  }
  private frame(data: Timeline) {
    const elapsed = Math.min(data.duration * data.repetitions, data.clock.now - data.task.start)
    const cycle = Math.min(Math.floor(elapsed/data.duration),data.repetitions-1)
    let remaining = elapsed - data.duration * cycle
    let index = 0
    while (index + 1 < data.frames.length && remaining >= data.frames[index].holdMs + transitionMs)
      remaining -= data.frames[index++].holdMs + transitionMs
    const current = data.frames[index]
    return {cycle, index, current, changing:remaining < transitionMs,
      hold:Math.max(0,current.holdMs + transitionMs - Math.max(transitionMs,remaining))/1000}
  }
  view(device: Device) {
    const data = this.active.get(device)
    if (!data || data.task.status !== 'running') return null
    const {cycle,index,hold,current,changing} = this.frame(data)
    return Object.freeze({cycles:data.repetitions, steps:data.frames.length, cycle:cycle+1, step:index+1,
      hold, changing, kind:current.kind, value:current.value})
  }
  sample(devices: Devices) {
    let changed = false
    for (const [device,data] of this.active) {
      const {current,index,cycle,changing} = this.frame(data)
      const done = data.task.status !== 'running'
      const key = 2 * (cycle * data.frames.length + index) + Number(changing)
      if (key === data.shown && !done) continue
      data.shown = key
      if (done) this.active.delete(device)
      if (!device.valid) continue
      changed = true
      const cancelled = data.task.status === 'cancelled'
      if (current.kind === 'block') {
        devices.commit(device, cancelled ? {targetTemperature:null, temperatureStatus:'idle'} :
          {targetTemperature:current.value, temperatureStatus:changing ? 'changing':'holding'})
      } else {
        devices.commit(device,{pumpMode:done ? 'off' : current.kind, pumpIndicator:done ? null : current.value,
          ventOpen:!cancelled && done && !!current.vent})
      }
    }
    return changed
  }
}
