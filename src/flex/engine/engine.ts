import { parseRequest, type DeviceRequest } from '../commands/request.ts'
import { translate } from '../commands/translate.ts'
export type { DeviceRequest } from '../commands/request.ts'
import { projectStep, type Animation, type Projection } from './projection.ts'
export type { Animation, Projection } from './projection.ts'
import type { Device, Devices } from '../runtime/devices.ts'
import type { Assembly } from '../runtime/assembly.ts'
import { travel, type Move, type RigPose } from '../motion/gantry.ts'
import { heads } from '../runtime/assembly.ts'
import { SimulationClock } from './clock.ts'
import { DeviceState } from '../state/deviceState.ts'
import { DeviceAccess, type Owner } from '../sessions/access.ts'
import { CommandError } from './errors.ts'
import {
  planHardwareCommand, durationOf, type Trace, type Command, type Step,
} from '../hardware/plan.ts'
export { CommandError } from './errors.ts'
export { jointValue, shakerConflict, supportedCommands, type Joint, type Command, type Step } from '../hardware/plan.ts'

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

export class Engine {
  readonly devices: Devices
  private readonly state: DeviceState
  private readonly access = new DeviceAccess()
  private projection?: Projection
  private pending?: Pending
  private log: Trace[] = []
  private abortEdit?: () => void
  private get editing() { return !!this.abortEdit }
  private guard?: () => boolean
  private fault?: Error
  get displayError() { return this.fault }
  private displayFailure(e: unknown) {
    this.fault = e instanceof Error ? e : new Error(String(e))
    try { this.projection?.fault?.(this.fault) } catch { /* reporting cannot fail a device command */ }
  }
  private changed() {
    try { this.projection?.changed() } catch (e) { this.displayFailure(e) }
  }
  attachProjection(projection?: Projection) {
    if (this.pending) throw new CommandError('DeviceBusy')
    this.projection = projection
    this.fault = undefined
  }
  bindInputGuard(check: () => boolean) { this.guard = check }
  snapshot() {
    return Object.freeze({
      ...this.state.snapshot(),
      session: this.access.view,
      now: this.now,
      command: this.command,
      paused: this.paused,
      tasks: Object.freeze(this.clock.tasks.map(task => Object.freeze({ ...task }))),
    })
  }
  get session() { return this.access.view }
  get continuousMotion() { return this.state.effects.hasContinuous(this.devices, this.now) }
  get identifyingTower() {
    // The vacuum module GLB contains the manifold only. A logical pulse
    // there has no visible emitter and must not keep the renderer awake.
    for (const device of this.state.identifications.keys()) if (device.part === 'stacker') return true
    return false
  }
  identification(device: Device) { return this.state.identifications.get(device) }
  get continuousPending() { return this.continuousMotion || this.identifyingTower }
  orbitTurns(device: Device) { return this.state.effects.orbitTurns(device, this.now) }
  shakerStatus(id: string) {
    const device = this.devices.byId(id)
    if (!device || device.part !== 'shaker') throw new CommandError('ModuleNotLoadedError')
    const trace = this.pending?.trace
    if (trace?.params.moduleId === id && this.progress?.kind === 'wait') {
      const speed = device.state.shakeSpeedRpm ?? 0
      if (trace.commandType === 'heaterShaker/deactivateShaker' && speed) return 'slowing down'
      if (trace.commandType === 'heaterShaker/setAndWaitForShakeSpeed' && Number(trace.params.value) !== speed)
        return Number(trace.params.value) > speed ? 'speeding up' : 'slowing down'
    }
    return this.state.effects.speedStatus(device, this.now)
  }
  transition(device: Device, channel: 'block' | 'lid') {
    return this.state.effects.transition(device, channel, this.now)
  }
  // A synchronous command may already have committed before its promise's
  // continuation runs. Each queued entry has a unique frozen input object.
  private lastCommit?: Readonly<{ input: Command; result?: string; receipt?: Trace['result'] }>
  committed(input: Command) {
    return this.lastCommit?.input === input ? this.lastCommit : undefined
  }
  readonly clock = new SimulationClock()
  private manualTime = false
  private hold = false
  get backgroundPending() {
    return Math.max(this.state.effects.deadline, this.clock.deadline) > this.now
  }
  setManualTime(enabled: boolean) {
    if (this.busy) throw new CommandError('DeviceBusy')
    this.manualTime = enabled
  }

  // The wizard can temporarily link the two slides before a head is present.
  // A hand-driven placement may leave the service rig offset between stages.
  servicePath(owner: Owner, name: Move, linked: boolean, start = this.pose) {
    this.access.check(owner)
    if (owner.kind !== 'maintenance' || this.busy || this.editing)
      throw new CommandError('NotMaintenanceOwner')
    const revision = this.revision
    const origin = this.state.locationRevision
    const loaded = heads.includes(this.assembly.left?.part ?? '')
    const path = travel(start, name, loaded, linked)
    const commandType = name === 'home' ? 'home' : 'calibration/moveToMaintenancePosition'
    return {
      path,
      commit: () => {
        this.access.check(owner)
        if (this.busy || this.editing || revision !== this.revision || origin !== this.state.locationRevision)
          throw new CommandError('StaleMotion')
        this.state.commitMotion(path.end, this.state.door, undefined, true)
        // Bridge and carriage adjustments are substeps, not upstream commands.
        if (name === 'lockCarriage' || name === 'plateRelease' || name === 'plateReady') return
        this.record({
          commandType, status: 'succeeded',
          params: name === 'home' ? Object.freeze({}) : Object.freeze({ position: name }),
          motion: Object.freeze({ start: Object.freeze({ ...start }), end: this.state.pose,
            intent: Object.freeze({ kind: 'home', reason: 'maintenance' }) }),
        })
      },
    }
  }
  // Manual presentations may hold a command until the operator reaches its
  // endpoint. They reuse the same planner and publish exactly once.
  manualEndpoint(command: Command, owner?: Owner) {
    this.access.check(owner)
    if (!owner || this.busy || this.editing || owner.kind === 'run' ||
        !['simulator/openDoor','simulator/closeDoor','home'].includes(command.commandType))
      throw new CommandError('DeviceBusy')
    if (command.commandType === 'home' && owner?.kind !== 'maintenance')
      throw new CommandError('NotMaintenanceOwner')
    if (command.commandType === 'home' && this.log.at(-1)?.commandType === 'home'
        && Object.values(this.pose).every(n => n === 0)) return
    if (command.commandType !== 'home' && Number(command.commandType === 'simulator/openDoor') === this.state.door) return
    const plan = planHardwareCommand(this.state, this.clock, command)
    plan.commit()
    this.record(plan.trace)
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
    this.changed()
  }
  get statusBarAnimation() { return this.state.statusBarAnimation }
  get statusBarRevision() { return this.state.statusBarRevision }
  get railLights() {
    return this.state.lights
  }
  get progress() {
    const job = this.pending
    if (!job) return
    let ms = job.elapsed
    let pose = this.state.pose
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
  get indicators() { return this.state.indicators }
  get annotations() { return this.state.annotations }
  get revision() {
    return this.state.layoutRevision
  }
  get now() {
    return this.clock.now
  }

  get reserved() { return this.access.kind === 'run' }
  reserve(runId: string, revision: number) {
    if (revision !== this.revision) throw new CommandError('StaleLayout')
    if (this.blocked) throw new CommandError('DeviceBusy')
    const owner = this.access.acquire('run', runId)
    this.changed()
    return owner
  }
  acquire(kind: 'maintenance' | 'manual') {
    if (this.busy || this.editing || this.hold) throw new CommandError('DeviceBusy')
    return this.access.acquire(kind)
  }
  release(owner: Owner) {
    this.access.check(owner)
    if (this.busy) throw new CommandError('DeviceBusy')
    this.abortEdit?.()
    this.access.release(owner)
    if (owner.kind === 'run') {
      this.lastCommit = undefined
      this.clock.release(owner.id)
      this.indicators.sample(this.devices)
      this.state.annotations.release(owner.id)
      this.hold = false
      this.changed()
    }
  }
  get locationRevision() { return this.state.locationRevision }
  constructor(devices: Devices, projection?: Projection) {
    this.devices = devices
    this.state = new DeviceState(devices)
    devices.spatial.addChangeHook(
      () => { if (this.blocked) throw new CommandError('DeviceBusy') },
      () => { this.state.layoutRevision++; this.changed() },
    )
    this.projection = projection
    if (projection?.blocked) this.guard = () => projection.blocked!()
    this.devices.setPoseSource(() => this.progress?.pose ?? this.state.pose)
  }
  get busy() { return !!this.pending }
  get blocked() {
    return this.access.active || this.editing || this.busy || this.hold || !!this.guard?.()
  }
  get paused() {
    return this.pending?.paused ?? this.hold
  }
  get command() {
    return this.pending?.trace.commandType
  }
  // Expose a detached view of the actual joint step. During prerequisite
  // motion a command can be in progress while the joint is still at rest.
  get movingJoint() {
    const job = this.pending
    if (!job) return
    let ms = job.elapsed
    for (const step of job.steps) {
      const length = durationOf(step)
      if (ms < length) {
        if (step.kind === 'joint' && step.target && step.from !== step.to)
          return { id: step.target.id, to: step.to }
        return
      }
      ms -= length
    }
  }
  get history(): readonly Trace[] {
    return this.log.slice()
  }
  get pose() { return { ...this.state.pose } }
  get motion() {
    return { ...this.state.pose, door: this.state.door, locationRevision: this.state.locationRevision }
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
    this.state.layoutRevision++
    this.changed()
    return true
  }

  validateAssembly(next: Assembly) { this.state.validateAssembly(next) }
  reconcile(next: Assembly) {
    if (next === this.assembly) return
    if (this.access.active || this.editing) throw new CommandError('DeviceBusy')
    this.validateAssembly(next)
    if (this.busy) this.cancel()
    this.state.replace(next)
  }
  // Keep the exclusive lease through async asset preparation. Revalidate
  // the snapshot and ownership at the synchronous publication boundary.
  prepareLayout(next: Assembly, parent?: Owner) {
    if (this.busy || this.editing || (parent && parent.kind !== 'maintenance')) throw new CommandError('DeviceBusy')
    this.access.check(parent)
    if (!parent && this.blocked) throw new CommandError('DeviceBusy')
    this.validateAssembly(next)
    const lease = parent ?? this.access.acquire('configuration')
    const revision = this.revision
    let closed = false
    let published = false
    const close = () => {
      if (closed) return
      closed = true
      this.abortEdit = undefined
      if (!parent) this.access.release(lease)
    }
    this.abortEdit = close
    const check = () => {
      if (closed || published || revision !== this.revision) throw new CommandError('StaleLayout')
      this.access.check(lease)
    }
    return {
      check,
      commit: () => {
        check()
        this.state.replace(next)
        published = true
      },
      close,
    }
  }
  // Initial pose import for fixtures. Live edits use the command path.
  observe(door: number, pose?: RigPose) {
    if (this.busy || this.access.active || this.editing) return
    this.state.commitMotion(pose ?? this.state.pose, door, pose ? undefined : this.state.lastSlot, false)
  }
  pause() {
    if (this.reserved || (!this.pending && (this.backgroundPending || this.continuousPending))) this.hold = true
    if (this.pending) this.pending.paused = true
  }
  resume() {
    const held = this.hold
    this.hold = false
    if (held && !this.pending) this.changed()
    if (this.pending) {
      this.pending.paused = false
      this.changed()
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
        job.commit()
      } catch (e) {
        error = e as Error
      }
    }
    if (!error) {
      for (const clip of job.clips) clip.commit?.()
    } else {
      this.state.effects.rollback(this.devices, job.steps, job.elapsed)
      for (const clip of job.clips.slice().reverse()) clip.reset?.()
      job.trace.status = error.name === 'Cancelled' ? 'cancelled' : 'failed'
      job.trace.error = error.name
    }
    this.pending = undefined
    this.record(job.trace)
    if (error) job.reject(error)
    else job.resolve()
    this.changed()
  }
  tick(deltaMs: number) {
    const job = this.pending
    if (this.paused) return
    if (!(deltaMs >= 0)) throw new RangeError('Invalid simulation time')
    if (!job) {
      if (this.clock.advanceIdle(deltaMs, this.state.effects.deadline, this.continuousPending)) {
        const settled = this.state.effects.sample(this.devices, this.now)
        if (this.indicators.sample(this.devices) || settled || (!this.backgroundPending && !this.continuousPending)) this.changed()
      }
      return
    }
    job.elapsed = Math.min(job.duration, job.elapsed + deltaMs * this.clock.speed)
    this.clock.advance(Math.max(0, job.started + job.elapsed - this.clock.now))
    this.state.effects.sample(this.devices, this.now)
    this.indicators.sample(this.devices)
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

  // Public command boundary. The planner's Command is an internal representation,
  // shared with pre-existing callers that already hold validated instance handles.
  async submit(input: DeviceRequest): Promise<string | undefined> {
    this.access.check()
    return this.execute(translate(parseRequest(input),this.devices,false))
  }
  async execute(command: Command, owner?: Owner): Promise<string | undefined> {
    if (Object.hasOwn(command,'params')) {
      if (owner) throw new CommandError('InvalidSessionCommand')
      return this.submit(command as unknown as DeviceRequest)
    }
    this.access.check(owner)
    if (owner && owner.kind !== 'run') throw new CommandError('InvalidSessionCommand')
    if (this.busy || this.editing || (!owner && this.blocked)) throw new CommandError('DeviceBusy')
    const runId = owner?.kind === 'run' ? owner.id : undefined
    const plan = planHardwareCommand(this.state, this.clock, command, runId)
    const { trace, steps, duration } = plan
    let result: string | undefined
    await new Promise<void>((resolve, reject) => {
      this.pending = {
        trace, steps, duration, clips: [], started: this.now, elapsed: 0, paused: false,
        commit: () => {
          result = plan.commit()
          if (runId) this.lastCommit = Object.freeze({ input: command, result, receipt:trace.result })
        },
        resolve, reject,
      }
      try {
        if (this.projection) {
          for (const step of steps) this.pending.clips.push(projectStep(this.projection, step, e => this.displayFailure(e)))
          this.changed()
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
