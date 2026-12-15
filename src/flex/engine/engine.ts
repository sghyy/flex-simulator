import { Device, Devices, type MechanicalState } from '../runtime/devices.ts'
import { heads, type Assembly } from '../runtime/assembly.ts'
import { home, travel, type RigPose } from '../motion/gantry.ts'

export type Joint = 'lid' | 'latch' | 'jaws' | 'door'
export type Step =
  | { kind: 'axes'; path: ReturnType<typeof travel> }
  | { kind: 'joint'; target?: Device; joint: Joint; from: number; to: number; duration: number }
export type Animation = { duration: number; sample(ms: number): void }
export type Projection = {
  begin(step: Step): Animation
  changed(): void
  blocked(): boolean
}
type Trace = {
  commandType: string
  params: Record<string, string>
  status: 'succeeded' | 'failed' | 'cancelled'
  error?: string
}
type Pending = {
  trace: Trace
  clips: Animation[]
  elapsed: number
  paused: boolean
  commit: () => void
  resolve: () => void
  reject: (error: Error) => void
}
export class CommandError extends Error {
  constructor(name: string, message = name) {
    super(message)
    this.name = name
  }
}

const mechanics = {
  'thermocycler/openLid': ['cycler', 'lid', true],
  'thermocycler/closeLid': ['cycler', 'lid', false],
  'heaterShaker/openLabwareLatch': ['shaker', 'latch', true],
  'heaterShaker/closeLabwareLatch': ['shaker', 'latch', false],
  'absorbanceReader/openLid': ['reader', 'lid', true],
  'absorbanceReader/closeLid': ['reader', 'lid', false],
  'robot/openGripperJaw': ['grip', 'jaws', true],
  'robot/closeGripperJaw': ['grip', 'jaws', false],
  'simulator/openDoor': ['robot', 'door', true],
  'simulator/closeDoor': ['robot', 'door', false],
} as const
export const supportedCommands = Object.freeze([
  ...Object.keys(mechanics),
  'home',
  'calibration/moveToMaintenancePosition',
])
type Service = 'front' | 'front96' | 'lower96'
export type Command = { commandType: string; id?: string; position?: Service; message?: string }

export function jointValue(device: Device) {
  const state = device.state
  if (device.part === 'grip') return state.jawWidthMm!
  if (device.part === 'cycler') return Number(state.lid_position === 'open')
  if (device.part === 'reader') return Number(!state.is_lid_on)
  return Number(state.labware_latch_status === 'open')
}

// No wall clock, Three.js objects or I/O in the engine. Only completed
// operations mutate state. The renderer samples a temporary motion timeline.
export class Engine {
  readonly devices: Devices
  private readonly projection?: Projection
  private pending?: Pending
  private log: Trace[] = []
  private pose: RigPose = home
  private door = 0
  private locationRevision = 0
  private layoutRevision = 0
  private owner?: string
  private elapsed = 0
  get revision() {
    return this.layoutRevision
  }
  get now() {
    return this.elapsed
  }
  get reserved() {
    return !!this.owner
  }
  reserve(runId: string, revision: number) {
    if (revision !== this.revision) throw new CommandError('StaleLayout')
    if (this.blocked) throw new CommandError('DeviceBusy')
    this.owner = runId
    this.projection?.changed()
  }
  release(runId: string) {
    if (this.owner !== runId) throw new CommandError('NotRunOwner')
    this.owner = undefined
    this.projection?.changed()
  }
  constructor(devices: Devices, projection?: Projection) {
    this.devices = devices
    this.projection = projection
  }
  get busy() {
    return !!this.pending
  }
  get blocked() {
    return this.reserved || this.busy || !!this.projection?.blocked()
  }
  get paused() {
    return this.pending?.paused ?? false
  }
  get command() {
    return this.pending?.trace.commandType
  }
  get history(): readonly Trace[] {
    return this.log.slice()
  }
  get motion() {
    return { ...this.pose, door: this.door, locationRevision: this.locationRevision }
  }
  get assembly() {
    return this.devices.assembly
  }
  validateAssembly(next: Assembly) {
    // A direct showroom edit or restoring a previous tray must not insert
    // a plate through a closed reader lid on a retained instance.
    for (const [slot, item] of Object.entries(next)) {
      if (item?.part !== 'reader' || !next[slot + '+']) continue
      const reader = this.devices.byId(item.id)
      if (reader?.state.is_lid_on && this.assembly[reader.mount + '+']?.id !== next[slot + '+']?.id)
        throw new CommandError('ReaderLidClosed')
    }
  }
  reconcile(next: Assembly) {
    if (next === this.assembly) return
    if (this.reserved) throw new CommandError('DeviceBusy')
    this.validateAssembly(next)
    if (this.busy) this.cancel()
    this.devices.reconcile(next)
    this.layoutRevision++
  }
  // Import the stable endpoints of the existing manual and maintenance workflows.
  observe(door: number, pose?: RigPose) {
    if (this.busy) return
    this.door = door
    if (pose) this.pose = { ...pose }
  }
  pause() {
    if (this.pending) this.pending.paused = true
  }
  resume() {
    if (this.pending) {
      this.pending.paused = false
      this.projection?.changed()
    }
  }
  cancel() {
    if (this.pending) this.finish(new CommandError('Cancelled'))
  }
  skip() {
    if (this.pending) {
      this.pending.paused = false
      this.tick(Infinity)
    }
  }

  private finish(error?: Error) {
    const job = this.pending!
    if (!error) {
      try {
        job.commit()
      } catch (e) {
        error = e as Error
      }
    }
    if (error) {
      for (const clip of job.clips.slice().reverse()) {
        try {
          clip.sample(0)
        } catch {
          /* preserve original failure */
        }
      }
      job.trace.status = error.name === 'Cancelled' ? 'cancelled' : 'failed'
      job.trace.error = error.name
    }
    this.pending = undefined
    this.log.push(Object.freeze(job.trace))
    if (this.log.length > 256) this.log.shift()
    if (error) job.reject(error)
    else job.resolve()
    this.projection?.changed()
  }
  tick(deltaMs: number) {
    const job = this.pending
    if (!job || job.paused) return
    if (!(deltaMs >= 0)) throw new RangeError('Invalid simulation time')
    job.elapsed += deltaMs
    let remaining = job.elapsed
    try {
      for (const clip of job.clips) {
        clip.sample(Math.min(remaining, clip.duration))
        if (remaining < clip.duration) return
        remaining -= clip.duration
      }
    } catch (e) {
      this.finish(e as Error)
      return
    }
    this.finish()
  }

  async execute({ commandType, id, position }: Command, runId?: string) {
    if (this.owner !== runId || this.busy || this.projection?.blocked()) throw new CommandError('DeviceBusy')
    const target = id === undefined ? undefined : this.devices.byId(id)
    if (id !== undefined && !target) throw new CommandError('ModuleNotLoadedError')
    const linked = heads.includes(this.assembly.left?.part ?? '')
    const steps: Step[] = []
    const params: Record<string, string> = {}
    let nextPose = this.pose
    let resetLocations = false
    let nextDoor = this.door
    let changes: MechanicalState | undefined
    let result: string | undefined
    const move = (name: 'home' | Service) => {
      const path = travel(this.pose, name, linked)
      steps.push({ kind: 'axes', path })
      nextPose = path.end
      resetLocations = true
    }
    if (commandType === 'home' || commandType === 'calibration/moveToMaintenancePosition') {
      if (id !== undefined) throw new CommandError('InvalidTarget')
      if (commandType === 'home') move('home')
      else {
        if (!position || !['front', 'front96', 'lower96'].includes(position))
          throw new CommandError('InvalidPosition')
        if ((position === 'front') === linked) throw new CommandError('WrongInstrumentType')
        params.position = position
        move(position)
      }
    } else {
      if (!Object.hasOwn(mechanics, commandType)) throw new CommandError('UnsupportedCommand', commandType)
      const [part, joint, open] = mechanics[commandType as keyof typeof mechanics]
      if (part === 'robot') {
        if (target) throw new CommandError('InvalidTarget')
        nextDoor = Number(open)
        steps.push({ kind: 'joint', joint: 'door', from: this.door, to: nextDoor, duration: 1950 })
      } else {
        if (!target || target.part !== part) throw new CommandError('WrongModuleTypeError')
        if (part !== 'grip') params.moduleId = target.id
        let to = Number(open)
        if (part === 'cycler') {
          move('home')
          changes = { lid_position: open ? 'open' : 'closed' }
          result = changes.lid_position
        } else if (part === 'shaker') {
          // 0.7 has no protocol pipette-location tracker. A non-home pose
          // conservatively withdraws before opening the latch.
          if (open && Object.values(this.pose).some((v) => v !== 0)) move('home')
          changes = { labware_latch_status: open ? 'open' : 'closed' }
        } else if (part === 'reader') {
          const grip = this.devices.at('extension')
          if (!grip || grip.part !== 'grip') throw new CommandError('GripperNotAttached')
          if (!open && this.devices.at(target.mount + '+')) throw new CommandError('OccupiedReader')
          move('home')
          changes = { is_lid_on: !open }
        } else {
          to = target.joints.jaws.rangeMm![Number(open)]
          changes = { jawWidthMm: to }
        }
        const from = jointValue(target)
        if (from !== to)
          steps.push({
            kind: 'joint',
            target,
            joint,
            from,
            to,
            duration: part === 'cycler' ? 2050 : part === 'shaker' ? 940 : part === 'reader' ? 2300 : 560,
          })
      }
    }
    const commit = () => {
      if (target && changes) this.devices.commit(target, changes)
      if (target?.part === 'reader' && steps.some((s) => s.kind === 'joint')) {
        const grip = this.devices.at('extension')!
        this.devices.commit(grip, { jawWidthMm: grip.joints.jaws.rangeMm![0] })
      }
      this.pose = nextPose
      this.door = nextDoor
      if (resetLocations) this.locationRevision++
    }
    await new Promise<void>((resolve, reject) => {
      const trace: Trace = { commandType, params: Object.freeze(params), status: 'succeeded' }
      this.pending = { trace, clips: [], elapsed: 0, paused: false, commit, resolve, reject }
      try {
        if (this.projection) {
          for (const step of steps) this.pending.clips.push(this.projection.begin(step))
          this.projection.changed()
        }
      } catch (e) {
        this.finish(e as Error)
        return
      }
      if (this.pending?.clips.length === 0) this.finish()
    })
    return result
  }
}
