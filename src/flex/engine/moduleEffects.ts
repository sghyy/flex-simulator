import type { Device, Devices, MechanicalState } from '../runtime/devices.ts'

const targets = {
  'temperatureModule/setTargetTemperature': 'temperature',
  'temperatureModule/deactivate': 'temperature',
  'temperatureModule/waitForTemperature': 'temperature',
  'heaterShaker/setTargetTemperature': 'shaker',
  'heaterShaker/waitForTemperature': 'shaker',
  'heaterShaker/deactivateHeater': 'shaker',
  'heaterShaker/setShakeSpeed': 'shaker',
  'heaterShaker/setAndWaitForShakeSpeed': 'shaker',
  'heaterShaker/deactivateShaker': 'shaker',
  'thermocycler/setTargetBlockTemperature': 'cycler',
  'thermocycler/setTargetLidTemperature': 'cycler',
  'thermocycler/waitForBlockTemperature': 'cycler',
  'thermocycler/waitForLidTemperature': 'cycler',
  'thermocycler/deactivateBlock': 'cycler',
  'thermocycler/deactivateLid': 'cycler',
  'vacuumModule/openVent': 'vacuum',
  'vacuumModule/closeVent': 'vacuum',
} as const
export const moduleCommands = Object.freeze(Object.keys(targets))

function invalid(name: string): never {
  const error = new Error(name)
  error.name = name
  throw error
}
function number(value?: number) {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid('InvalidSetpoint')
  return value
}
type Channel = 'lid' | 'block'
type Transition = {
  device: Device
  channel: Channel
  start: number
  end: number
  from?: number
  target: number
  cancel?: () => void
}
type Orbit = { start: number; offset: number; rpm: number; previous?: number; cancel?: () => void }
type Effect = {
  duration: number
  taskDuration?: number
  changes: MechanicalState
  commit?: (at?: number, cancel?: () => void) => void
}

// Indicators use a fixed display delay only. Neither a thermal model nor a sensor.
const displayDelay = 1500
const spinDelay = 350
export class ModuleEffects {
  private transitions: Transition[] = []
  private orbits = new Map<Device, Orbit>()
  private sampledAt = 0
  get deadline() {
    return this.transitions.reduce((latest, t) => Math.max(latest, t.end), 0)
  }
  // The normal command path registers loops on commit. Restored device state
  // may already be active when a renderer attaches, with no command to replay.
  hasContinuous(devices: Devices, now: number) {
    for (const device of devices.all) {
      if (device.part !== 'shaker') continue
      const rpm = device.state.shakeSpeedRpm ?? 0
      if (rpm !== (this.orbits.get(device)?.rpm ?? 0)) this.setOrbit(device, rpm, now)
    }
    return this.orbits.size > 0
  }
  orbitTurns(device: Device, now: number) {
    const orbit = this.orbits.get(device)
    if (!device.valid || !orbit) return undefined
    return orbit.offset + (Math.max(0, now - orbit.start) * orbit.rpm) / 60000
  }
  speedStatus(device: Device, now: number) {
    const orbit = this.orbits.get(device)
    if (orbit?.previous !== undefined && now - orbit.start < spinDelay && orbit.previous !== orbit.rpm)
      return orbit.rpm > orbit.previous ? 'speeding up' : 'slowing down'
    return device.state.shakeSpeedRpm ? 'holding at target' : 'idle'
  }
  // A cancelled stop restores the entry pose. Exclude the time spent
  // settling from this loop alone, retaining other loops and deadlines.
  rollback(devices: Devices, steps: readonly { kind: string; stopOrbitId?: string }[], elapsed: number) {
    const stop = steps.find((step) => step.stopOrbitId)
    if (!stop?.stopOrbitId) return
    const device = devices.byId(stop.stopOrbitId)
    const orbit = device && this.orbits.get(device)
    if (orbit) orbit.start += elapsed
  }
  private setOrbit(device: Device, rpm: number, now: number, cancel?: () => void) {
    this.orbits.get(device)?.cancel?.()
    if (rpm > 0 && Number.isFinite(rpm)) {
      const offset = this.orbitTurns(device, now) ?? 0
      const previous = cancel ? device.state.shakeSpeedRpm ?? 0 : undefined
      this.orbits.set(device, { start: now, offset, rpm, previous, cancel })
    } else this.orbits.delete(device)
  }
  // Only interpolate a value when a prior endpoint is known. An initial
  // transition exposes progress without inventing an ambient sensor reading.
  transition(device: Device, channel: Channel, now: number) {
    if (!device.valid) return undefined
    const track = this.transitions.find((t) => t.device === device && t.channel === channel)
    if (!track) return undefined
    const { start, end, from, target } = track
    const fraction = Math.min(1, Math.max(0, (now - start) / (end - start)))
    const value = from === undefined ? undefined : (1 - fraction) * from + fraction * target
    return { start, end, fraction, target, value, from }
  }
  reconcile() {
    this.transitions = this.transitions.filter((t) => {
      if (!t.device.valid) t.cancel?.()
      return t.device.valid
    })
    for (const device of this.orbits.keys()) if (!device.valid) this.setOrbit(device, 0, this.sampledAt)
  }
  sample(devices: Devices, ms: number) {
    this.sampledAt = ms
    let settled = false
    this.transitions = this.transitions.filter((t) => {
      if (!t.device.valid) return false
      if (ms < t.end) return true
      devices.commit(
        t.device,
        t.channel === 'lid' ? { lidTemperatureStatus: 'holding' } : { temperatureStatus: 'holding' },
      )
      settled = true
      return false
    })
    return settled
  }
  plan(command: string, device: Device | undefined, value: number | undefined, now: number): Effect {
    const part = targets[command as keyof typeof targets]
    if (!device || !part || (part === 'vacuum' ? !device.part.startsWith('vacuum') : part !== device.part))
      invalid('WrongModuleTypeError')
    const op = command.split('/')[1]
    if (part === 'vacuum') return { duration: 300, changes: { ventOpen: op === 'openVent' } }
    if (op === 'deactivateShaker')
      return { duration: spinDelay, changes: { shakeSpeedRpm: 0 }, commit: () => this.setOrbit(device, 0, this.sampledAt) }
    if (op === 'setShakeSpeed' || op === 'setAndWaitForShakeSpeed') {
      if (device.state.labware_latch_status !== 'closed') invalid('LatchNotClosed')
      const speed = number(value)
      if (speed <= 0) invalid('InvalidSetpoint')
      return {
        duration: op === 'setShakeSpeed' ? 0 : spinDelay,
        taskDuration: op === 'setShakeSpeed' ? spinDelay : undefined,
        changes: { shakeSpeedRpm: speed },
        commit: (at = Math.max(this.sampledAt, now), cancel) => this.setOrbit(device, speed, at, cancel),
      }
    }
    const lid = op.includes('Lid')
    const channel = lid ? 'lid' : 'block'
    const match = (t: Transition) => t.channel === channel && t.device === device
    if (op.startsWith('wait')) {
      if ((lid ? device.state.lidTarget : device.state.targetTemperature) == null) invalid('NoTargetSet')
      const remaining = Math.max(0, (this.transitions.find(match)?.end ?? now) - now)
      return { duration: remaining, changes: {} }
    }
    const target = op.startsWith('deactivate') ? null : number(value)
    const state = target === null ? 'idle' : 'changing'
    return {
      duration: 0,
      taskDuration: target === null ? undefined : displayDelay,
      changes: lid
        ? { lidTarget: target, lidTemperatureStatus: state }
        : { targetTemperature: target, temperatureStatus: state },
      commit: (start = Math.max(this.sampledAt, now), cancel) => {
        const active = this.transition(device, channel, start)
        const previous = lid ? device.state.lidTarget : device.state.targetTemperature
        const from = active ? active.value : previous ?? undefined
        this.transitions.find(match)?.cancel?.()
        this.transitions = this.transitions.filter((t) => !match(t))
        if (target !== null)
          this.transitions.push({ channel, device, start, end: start + displayDelay, from, target, cancel })
      },
    }
  }
}
