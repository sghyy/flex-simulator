import { Device, Devices, type MechanicalState } from '../runtime/devices.ts'
import { base, heads, type Assembly } from '../runtime/assembly.ts'
import { isNozzle } from '../runtime/spatial.ts'
import { home, leg, travel, type RigPose } from '../motion/gantry.ts'

import { moduleCommands, ModuleEffects } from './moduleEffects.ts'
import { SimulationClock } from './clock.ts'
import { planReaderTransfer, type ReaderTransferPlan } from '../motion/readerTransfer.ts'

import { planCarry, type CarryPlan } from '../motion/carry.ts'
import { planTip, type TipPlan } from '../motion/tip.ts'
import { checkTipPath } from '../motion/tipClearance.ts'
import { planDiscard, surfacePreview, type DiscardPlan } from '../motion/preview.ts'

export type Joint = 'lid' | 'latch' | 'jaws' | 'door'
export type Step =
  | { kind: 'carry'; plan: CarryPlan }
  | { kind: 'tip'; plan: TipPlan }
  | { kind: 'discard'; plan: DiscardPlan }
  | { kind: 'reader'; target: Device; plan: ReaderTransferPlan }
  | { kind: 'wait'; duration: number; stopOrbitId?: string; pose?: RigPose }
  | { kind: 'axes'; path: ReturnType<typeof travel> }
  | { kind: 'joint'; target?: Device; joint: Joint; from: number; to: number; duration: number }
export type Animation = { duration: number; sample(ms: number): void; reset?(): void; commit?(): void }
export type Projection = {
  begin(step: Step): Animation
  changed(): void
  blocked(): boolean
}
type TraceFields = Record<string, string | number | boolean | readonly string[]>
type MotionReason =
  | 'explicit'
  | 'maintenance'
  | 'cycler-lid'
  | 'latch'
  | 'shake'
  | 'tool'
  | 'carry'
  | 'reader'
  | 'cycler-lifter'
  | 'run-start'
type MotionIntent = Readonly<{ kind: 'home' | 'retract'; reason: MotionReason }>
type Trace = {
  commandType: string
  key?: string
  // Planned display endpoints, separate from command parameters. Only a
  // succeeded trace commits the endpoint to the device.
  motion?: Readonly<{ start: Readonly<RigPose>; end: Readonly<RigPose>; intent?: MotionIntent }>
  params: Readonly<TraceFields>
  result?: Readonly<TraceFields>
  status: 'succeeded' | 'failed' | 'cancelled'
  error?: string
}
type Pending = {
  trace: Trace
  steps: Step[]
  duration: number
  clips: Animation[]
  started: number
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
  ...moduleCommands,
  'moveLabware',
  'pickUpTip',
  'dropTip',
  'moveToWell',
  'waitForDuration',
  'createTimer',
  'waitForTasks',
  'comment',
  'setRailLights',
  'home',
  'calibration/moveToMaintenancePosition',
])
type Service = 'front' | 'front96' | 'lower96'
export type Command = {
  commandType: string
  key?: string
  /** @deprecated All previews now continue from the visible rig pose. */
  continuous?: boolean
  surface?: boolean
  id?: string
  position?: Service
  message?: string
  durationMs?: number
  taskIds?: readonly string[]
  on?: boolean
  value?: number
  destination?: string
  slot?: string
  well?: string
  nozzle?: string
  layout?: string
}

export function jointValue(device: Device) {
  const state = device.state
  if (device.part === 'grip') return state.jawWidthMm!
  if (device.part === 'cycler') return Number(state.lid_position === 'open')
  if (device.part === 'reader') return Number(!state.is_lid_on)
  return Number(state.labware_latch_status === 'open')
}

// Flex 10.1.0 state/motion.py distinguishes the latch from the orbit.
// Losing the logical target is conservative for the slides only, never XY.
export function shakerConflict(mount: string, last: string | undefined, action: 'latch' | 'shake') {
  if (!last) return true
  if (last[1] === '4') return false
  const row = Math.abs(last.charCodeAt(0) - mount.charCodeAt(0))
  const column = Math.abs(Number(last[1]) - Number(mount[1]))
  return row + column <= 1 && (action === 'shake' || row === 0)
}

function durationOf(step: Step) {
  if (step.kind === 'axes') return step.path.duration
  if ('plan' in step) return step.plan.duration
  return step.duration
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
  private lastSlot?: string
  private layoutRevision = 0
  private owner?: string
  // A synchronous command may already have committed before its promise's
  // continuation runs. Each queued entry has a unique frozen input object.
  private lastCommit?: Readonly<{ input: Command; result?: string }>
  committed(input: Command) {
    return this.lastCommit?.input === input ? this.lastCommit : undefined
  }
  readonly clock = new SimulationClock()
  private readonly effects = new ModuleEffects()
  private manualTime = false
  private hold = false
  get backgroundPending() {
    return Math.max(this.effects.deadline, this.clock.deadline) > this.now
  }
  setManualTime(enabled: boolean) {
    if (this.busy) throw new CommandError('DeviceBusy')
    this.manualTime = enabled
  }
  commitManualDoor(open: boolean) {
    if (this.reserved || this.busy) throw new CommandError('DeviceBusy')
    const value = Number(open)
    if (value === this.door) return
    this.door = value
    this.record({
      commandType: open ? 'simulator/openDoor' : 'simulator/closeDoor',
      params: Object.freeze({}),
      status: 'succeeded',
    })
  }
  private record(trace: Trace) {
    this.log.push(Object.freeze(trace))
    if (this.log.length > 256) this.log.shift()
  }
  step(ms: number) {
    if (!Number.isFinite(ms) || ms < 0) throw new RangeError('Invalid simulation time')
    const job = this.pending
    if (!job || !job.paused) throw new CommandError('NotPaused')
    job.paused = false
    try {
      this.tick(ms / this.clock.speed)
    } finally {
      if (this.pending === job) job.paused = true
    }
    this.projection?.changed()
  }
  private lights = true
  get railLights() {
    return this.lights
  }
  get progress() {
    const job = this.pending
    if (!job) return
    let ms = job.elapsed
    let pose = this.pose
    for (const step of job.steps) {
      const duration = durationOf(step)
      if (ms < duration) {
        if (step.kind === 'reader') return { kind: step.kind, ...step.plan.at(ms) }
        if (step.kind === 'carry') return { kind: step.kind, ...step.plan.at(ms) }
        if (step.kind === 'tip') return { kind: step.kind, ...step.plan.at(ms) }
        if (step.kind === 'discard') return { kind: step.kind, ...step.plan.at(ms) }
        if (step.kind === 'axes') return { kind: step.kind, pose: step.path.at(ms) }
        if (step.kind === 'wait' && step.pose)
          return { kind: step.kind, fraction: ms / duration, pose: step.pose }
        return { kind: step.kind, fraction: ms / duration, pose }
      }
      // Hold the last sampled endpoint across a following joint or wait.
      // The committed pose is still needed if the command is cancelled.
      if (step.kind === 'axes') pose = step.path.end
      else if ('plan' in step) pose = step.plan.end
      ms -= duration
    }
  }
  get revision() {
    return this.layoutRevision
  }
  get now() {
    return this.clock.now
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
    this.lastCommit = undefined
    this.clock.release(runId)
    this.owner = undefined
    this.hold = false
    this.projection?.changed()
  }
  constructor(devices: Devices, projection?: Projection) {
    this.devices = devices
    this.projection = projection
    this.devices.setPoseSource(() => this.progress?.pose ?? this.pose)
  }
  get busy() {
    return !!this.pending
  }
  get blocked() {
    return this.reserved || this.busy || !!this.projection?.blocked()
  }
  get paused() {
    return this.pending?.paused ?? this.hold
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
  get hasMissingTips() {
    return this.devices.spatial.hasMissingTips
  }
  resetTipRacks() {
    if (this.blocked) throw new CommandError('DeviceBusy')
    if (!this.devices.spatial.resetTipRacks()) return false
    this.layoutRevision++
    this.projection?.changed()
    return true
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
    this.lastSlot = undefined
    this.effects.reconcile()
    this.layoutRevision++
  }
  // Import the stable endpoints of the existing manual and maintenance workflows.
  observe(door: number, pose?: RigPose) {
    if (this.busy || this.reserved) return
    this.door = door
    if (pose) {
      this.pose = { ...pose }
      this.lastSlot = undefined
    }
  }
  pause() {
    if (this.reserved) this.hold = true
    if (this.pending) this.pending.paused = true
  }
  resume() {
    const held = this.hold
    this.hold = false
    if (held && !this.pending) this.projection?.changed()
    if (this.pending) {
      this.pending.paused = false
      this.projection?.changed()
    }
  }
  cancel() {
    if (this.pending) this.finish(new CommandError('Cancelled'))
  }
  // A stopped run may settle a visible transfer after contact. Pausing the
  // queue first prevents a second command from starting during settlement.
  settleHandling() {
    const job = this.pending
    if (!job || !job.paused) return false
    let ms = job.elapsed
    for (const step of job.steps) {
      if (step.kind === 'reader' || step.kind === 'carry') {
        if (step.plan.at(Math.min(ms, step.plan.duration)).hold === 'source') return false
        this.skip()
        return true
      }
      if (step.kind === 'tip' || step.kind === 'discard') {
        if (ms < step.plan.contactMs) return false
        this.skip()
        return true
      }
      ms -= durationOf(step)
      if (ms < 0) return false
    }
    return false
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
        for (const clip of job.clips) clip.commit?.()
        job.commit()
      } catch (e) {
        error = e as Error
      }
    }
    if (error) {
      for (const clip of job.clips.slice().reverse()) {
        try {
          if (clip.reset) clip.reset()
          else clip.sample(0)
        } catch {
          /* preserve original failure */
        }
      }
      job.trace.status = error.name === 'Cancelled' ? 'cancelled' : 'failed'
      job.trace.error = error.name
    }
    this.pending = undefined
    this.record(job.trace)
    if (error) job.reject(error)
    else job.resolve()
    this.projection?.changed()
  }
  tick(deltaMs: number) {
    const job = this.pending
    if (this.paused) return
    if (!(deltaMs >= 0)) throw new RangeError('Invalid simulation time')
    if (!job) {
      // Only a pending visual transition or timer keeps the idle device clock alive.
      const end = Math.max(this.clock.deadline, this.effects.deadline)
      if (this.now < end) {
        this.clock.advance(Math.min(end - this.now, deltaMs * this.clock.speed))
        this.effects.sample(this.devices, this.now)
        if (!this.backgroundPending) this.projection?.changed()
      }
      return
    }
    job.elapsed = Math.min(job.duration, job.elapsed + deltaMs * this.clock.speed)
    this.clock.advance(Math.max(0, job.started + job.elapsed - this.clock.now))
    this.effects.sample(this.devices, this.now)
    let remaining = job.elapsed === job.duration ? Infinity : job.elapsed
    try {
      for (const [i, step] of job.steps.entries()) {
        const length = durationOf(step)
        const clip = job.clips[i]
        // The plan sets logical time. A projection may use a differently scaled clip.
        if (clip) clip.sample(length ? clip.duration * Math.min(1, remaining / length) : clip.duration)
        if (remaining < length) return
        remaining -= length
      }
    } catch (e) {
      this.finish(e as Error)
      return
    }
    this.finish()
  }

  async execute(command: Command, runId?: string) {
    const { commandType, id, position } = command
    if (this.owner !== runId || this.busy || this.projection?.blocked()) throw new CommandError('DeviceBusy')
    const target = id === undefined ? undefined : this.devices.byId(id)
    if (id !== undefined && !target) throw new CommandError('ModuleNotLoadedError')
    const linked = heads.includes(this.assembly.left?.part ?? '')
    const steps: Step[] = []
    const params: TraceFields = {}
    let nextPose = this.pose
    let resetLocations = false
    let nextDoor = this.door
    let changes: MechanicalState | undefined
    let result: string | undefined
    let nextSlot = this.lastSlot
    let intent: MotionIntent | undefined
    const move = (name: 'home' | 'retract' | Service, reason: MotionReason) => {
      const path = travel(nextPose, name, linked)
      intent = Object.freeze({ kind: name === 'retract' ? 'retract' : 'home', reason })
      if (path.duration) steps.push({ kind: 'axes', path })
      nextPose = path.end
      nextSlot = undefined
      resetLocations = true
      return nextPose
    }
    const axes = (end: RigPose) => {
      const path = leg(nextPose, end, linked)
      if (path) steps.push({ kind: 'axes', path: { ...path, end } })
      nextPose = end
      resetLocations = true
    }
    const startPreview = () => move('retract', 'tool')
    let sideEffect: undefined | (() => void)
    if (commandType === 'waitForDuration' || commandType === 'createTimer') {
      const duration = command.durationMs
      if (duration === undefined || !Number.isFinite(duration) || duration < 0 || id !== undefined)
        throw new CommandError('InvalidDuration')
      if (command.message !== undefined) {
        if (typeof command.message !== 'string') throw new CommandError('InvalidComment')
        params.message = command.message
      }
      params[commandType === 'createTimer' ? 'time' : 'seconds'] = duration / 1000
      if (commandType === 'createTimer')
        sideEffect = () => {
          result = this.clock.create(duration, runId)
        }
      else steps.push({ kind: 'wait', duration })
    } else if (commandType === 'waitForTasks') {
      if (!Array.isArray(command.taskIds) || id !== undefined) throw new CommandError('InvalidTasks')
      const duration = this.clock.remaining(command.taskIds, runId)
      params.task_ids = Object.freeze([...command.taskIds])
      steps.push({ kind: 'wait', duration })
    } else if (commandType === 'moveLabware') {
      if (!target || !command.destination) throw new CommandError('InvalidDestination')
      // The Gen2 lifter branch requests full home. Other transfers only
      // withdraw vertical mounts before approaching the object from here.
      const lifter = target.mount.endsWith('+') && this.devices.at(base(target.mount))?.part === 'cycler'
      const start = lifter ? move('home', 'cycler-lifter') : move('retract', 'carry')
      const plan = planCarry(this.devices, target.id, command.destination, start)
      this.validateAssembly(plan.next)
      nextPose = plan.end
      params.labwareId = target.id
      params.to = command.destination
      steps.push({ kind: 'carry', plan })
      sideEffect = () => {
        this.devices.reconcile(plan.next)
        this.effects.reconcile()
        this.devices.commit(this.devices.byId(plan.gripId)!, {
          jawWidthMm: plan.at(plan.duration).jawWidthMm,
        })
        this.layoutRevision++
      }
    } else if (commandType === 'moveToWell') {
      const { slot, well } = command
      const nozzle =
        command.nozzle ??
        (target && command.surface ? (this.devices.spatial.heldTips(target)[0]?.nozzle ?? 'A1') : undefined)
      if (!target || target.definition?.kind !== 'pipette' || !nozzle || !isNozzle(target, nozzle))
        throw new CommandError('InvalidNozzle')
      if (!slot || !(command.surface ? /^[A-D][123]\+*$/ : /^[A-D][123]$/).test(slot) || !well)
        throw new CommandError('InvalidWell')
      const ware = this.devices.spatial.labware(slot)
      if (!ware || ware.children.length || !Object.hasOwn(ware.wells_by_name(), well))
        throw new CommandError('InvalidWell')
      const start = startPreview()
      nextSlot = base(slot)
      if (command.surface) {
        const visit = surfacePreview(this.devices, target, ware, well, nozzle, start)
        axes(visit.above)
        axes(visit.target)
        steps.push({ kind: 'wait', duration: 250, pose: visit.target })
        axes(visit.above)
        params.surface = true
        params.contact = visit.contact
      } else {
        const marker = this.devices.spatial.anchorMm(target, nozzle, home)!
        const [x, y] = ware.wells_by_name()[well].worldMm(home)
        const end = { ...home, x: x - marker[0], y: y - marker[1] }
        checkTipPath(this.devices, end, undefined, start)
        axes(end)
      }
      Object.assign(params, { pipetteId: target.id, labwareId: ware.id, well, nozzle })
    } else if (commandType === 'dropTip' && command.destination !== undefined) {
      if (!target || command.slot || command.well) throw new CommandError('InvalidTipTarget')
      const plan = planDiscard(this.devices, target.id, command.destination, startPreview())
      Object.assign(params, {
        pipetteId: target.id,
        destination: command.destination,
        count: plan.matches.length,
      })
      steps.push({ kind: 'discard', plan })
      nextPose = plan.end
      nextSlot = base(command.destination)
      sideEffect = plan.commit
    } else if (commandType === 'pickUpTip' || commandType === 'dropTip') {
      if (!target || !command.slot || !command.well || !command.nozzle)
        throw new CommandError('InvalidTipTarget')
      const plan = planTip(
        this.devices,
        target.id,
        command.slot,
        command.well,
        command.nozzle,
        commandType === 'pickUpTip',
        command.layout,
        startPreview(),
      )
      nextPose = plan.end
      params.pipetteId = target.id
      nextSlot = base(plan.rack.mount)
      params.rackId = plan.rack.id
      params.nozzle = command.nozzle
      params.layout = plan.layout
      params.count = plan.matches.length
      params.well = command.well
      steps.push({ kind: 'tip', plan })
      sideEffect = plan.commit
    } else if (moduleCommands.includes(commandType)) {
      const effect = this.effects.plan(commandType, target, command.value, this.now)
      if (
        (commandType === 'heaterShaker/setShakeSpeed' ||
          commandType === 'heaterShaker/setAndWaitForShakeSpeed') &&
        target &&
        shakerConflict(target.mount, nextSlot, 'shake')
      )
        move('retract', 'shake')
      if (effect.duration)
        steps.push({
          kind: 'wait',
          duration: effect.duration,
          ...(commandType === 'heaterShaker/deactivateShaker' ? { stopOrbitId: target!.id } : {}),
        })
      changes = effect.changes
      sideEffect = effect.commit
      params.moduleId = target!.id
      if (command.value !== undefined) params.value = String(command.value)
    } else if (commandType === 'comment') {
      if (typeof command.message !== 'string' || id !== undefined) throw new CommandError('InvalidComment')
      params.message = command.message
    } else if (commandType === 'setRailLights') {
      const on = command.on
      if (typeof on !== 'boolean' || id !== undefined) throw new CommandError('InvalidLights')
      params.on = on
      sideEffect = () => {
        this.lights = on
      }
    } else if (commandType === 'home' || commandType === 'calibration/moveToMaintenancePosition') {
      if (id !== undefined) throw new CommandError('InvalidTarget')
      if (commandType === 'home') move('home', 'explicit')
      else {
        if (!position || !['front', 'front96', 'lower96'].includes(position))
          throw new CommandError('InvalidPosition')
        if ((position === 'front') === linked) throw new CommandError('WrongInstrumentType')
        params.position = position
        move(position, 'maintenance')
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
          move('home', 'cycler-lid')
          changes = { lid_position: open ? 'open' : 'closed' }
          result = changes.lid_position
        } else if (part === 'shaker') {
          if (open && target.state.shakeSpeedRpm) throw new CommandError('ShakerActive')
          if (open && shakerConflict(target.mount, nextSlot, 'latch')) move('retract', 'latch')
          changes = { labware_latch_status: open ? 'open' : 'closed' }
        } else if (part === 'reader') {
          const grip = this.devices.at('extension')
          if (!grip || grip.part !== 'grip') throw new CommandError('GripperNotAttached')
          if (!open && this.devices.at(target.mount + '+')) throw new CommandError('OccupiedReader')
          changes = { is_lid_on: !open }
        } else {
          to = target.joints.jaws.rangeMm![Number(open)]
          changes = { jawWidthMm: to }
        }
        const from = jointValue(target)
        if (from !== to && part === 'reader') {
          const initial = this.devices.at('extension')!.state.jawWidthMm!
          const plan = planReaderTransfer(target.mount, open, initial, linked, move('retract', 'reader'))
          nextPose = plan.end
          steps.push({ kind: 'reader', target, plan })
        } else if (from !== to)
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
      sideEffect?.()
      if (target && changes) this.devices.commit(target, changes)
      if (target?.part === 'reader' && steps.some((s) => s.kind === 'reader')) {
        const grip = this.devices.at('extension')!
        this.devices.commit(grip, { jawWidthMm: grip.joints.jaws.rangeMm![0] })
      }
      this.lastSlot = nextSlot
      this.pose = nextPose
      this.door = nextDoor
      if (resetLocations) this.locationRevision++
      if (runId) this.lastCommit = Object.freeze({ input: command, result })
    }
    await new Promise<void>((resolve, reject) => {
      const trace: Trace = { commandType, params: Object.freeze(params), status: 'succeeded' }
      if (command.key !== undefined) trace.key = command.key
      if (intent || steps.some((s) => s.kind === 'axes' || 'plan' in s))
        trace.motion = Object.freeze({
          intent,
          start: Object.freeze({ ...this.pose }),
          end: Object.freeze({ ...nextPose }),
        })
      this.pending = {
        trace,
        steps,
        duration: steps.reduce((n, s) => n + durationOf(s), 0),
        clips: [],
        started: this.now,
        elapsed: 0,
        paused: false,
        commit: () => {
          commit()
          if (commandType === 'createTimer')
            trace.result = Object.freeze({ task_id: result!, time: params.time })
          else if (commandType === 'waitForTasks') trace.result = Object.freeze({ task_ids: params.task_ids })
          else if (['comment', 'waitForDuration', 'setRailLights'].includes(commandType))
            trace.result = Object.freeze({})
        },
        resolve,
        reject,
      }
      try {
        if (this.projection) {
          for (const step of steps) this.pending.clips.push(this.projection.begin(step))
          this.projection.changed()
        }
      } catch (e) {
        this.finish(e as Error)
        return
      }
      if ((!this.projection && !this.manualTime) || this.pending?.duration === 0) this.tick(Infinity)
    })
    return result
  }
}
