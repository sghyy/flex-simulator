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
type Transition = { channel: 'lid' | 'block'; until: number; device: Device }
type Effect = { duration: number; changes: MechanicalState; commit?: () => void }

// Indicators use a fixed display delay only. Neither a thermal model nor a sensor.
const displayDelay = 1500
export class ModuleEffects {
  private transitions: Transition[] = []
  get deadline() {
    return this.transitions.reduce((latest, t) => Math.max(latest, t.until), 0)
  }
  reconcile() {
    this.transitions = this.transitions.filter((t) => t.device.valid)
  }
  sample(devices: Devices, ms: number) {
    this.transitions = this.transitions.filter((t) => {
      if (!t.device.valid) return false
      if (ms < t.until) return true
      devices.commit(
        t.device,
        t.channel === 'lid' ? { lidTemperatureStatus: 'holding' } : { temperatureStatus: 'holding' },
      )
      return false
    })
  }
  plan(command: string, device: Device | undefined, value: number | undefined, now: number): Effect {
    const part = targets[command as keyof typeof targets]
    if (!device || !part || (part === 'vacuum' ? !device.part.startsWith('vacuum') : part !== device.part))
      invalid('WrongModuleTypeError')
    const op = command.split('/')[1]
    if (part === 'vacuum') return { duration: 300, changes: { ventOpen: op === 'openVent' } }
    if (op === 'deactivateShaker') return { duration: 350, changes: { shakeSpeedRpm: 0 } }
    if (op === 'setShakeSpeed' || op === 'setAndWaitForShakeSpeed') {
      if (device.state.labware_latch_status !== 'closed') invalid('LatchNotClosed')
      const speed = number(value)
      if (speed <= 0) invalid('InvalidSetpoint')
      return { duration: op === 'setShakeSpeed' ? 0 : 350, changes: { shakeSpeedRpm: speed } }
    }
    const lid = op.includes('Lid')
    const channel = lid ? 'lid' : 'block'
    const match = (t: Transition) => t.channel === channel && t.device === device
    if (op.startsWith('wait')) {
      if ((lid ? device.state.lidTarget : device.state.targetTemperature) == null) invalid('NoTargetSet')
      const remaining = Math.max(0, (this.transitions.find(match)?.until ?? now) - now)
      return { duration: remaining, changes: {} }
    }
    const target = op.startsWith('deactivate') ? null : number(value)
    const state = target === null ? 'idle' : 'changing'
    return {
      duration: 0,
      changes: lid
        ? { lidTarget: target, lidTemperatureStatus: state }
        : { targetTemperature: target, temperatureStatus: state },
      commit: () => {
        this.transitions = this.transitions.filter((t) => !match(t))
        if (target !== null) this.transitions.push({ channel, device, until: now + displayDelay })
      },
    }
  }
}
