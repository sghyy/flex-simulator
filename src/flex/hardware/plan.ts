import { indicatorCommands, type Indicator } from '../simulation/indicators.ts'
import hardware from '../data/hardware.ts'
import { annotationCommands } from '../simulation/annotations.ts'
import type { Device, MechanicalState } from '../runtime/devices.ts'
import { base, heads } from '../runtime/assembly.ts'
import { isNozzle, type Labware } from '../runtime/spatial.ts'
import { home, leg, rigAxes, travel, type RigAxis, type RigPose, type SlideAxis } from '../motion/gantry.ts'

import { moduleCommands } from '../engine/moduleEffects.ts'
import type { SimulationClock } from '../simulation/clock.ts'
import { planReaderTransfer, type ReaderTransferPlan } from '../motion/readerTransfer.ts'

import { planCarry, type CarryPlan } from '../motion/carry.ts'
import { planTip, type TipPlan } from '../motion/tip.ts'
import { checkTipPath } from '../motion/tipClearance.ts'
import { planDiscard, surfacePath, type DiscardPlan, type SurfaceReference, type SurfaceRoute } from '../motion/preview.ts'

import { CommandError } from '../engine/errors.ts'
import type { DeviceState, StatusBarAnimation } from '../state/deviceState.ts'

export type Joint = 'lid' | 'latch' | 'jaws' | 'door'
export type Step =
  | { kind: 'carry'; plan: CarryPlan }
  | { kind: 'tip'; plan: Omit<TipPlan, 'commit'> }
  | { kind: 'discard'; plan: Omit<DiscardPlan, 'commit'> }
  | { kind: 'reader'; target: Device; plan: ReaderTransferPlan }
  | { kind: 'wait'; duration: number; stopOrbitId?: string; pose?: RigPose }
  | { kind: 'axes'; path: ReturnType<typeof travel> }
  | { kind: 'joint'; target?: Device; joint: Joint; from: number; to: number; duration: number }
type TraceFields = Record<string, string | number | boolean | readonly string[] | null>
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
type MotionIntent = Readonly<{ kind: 'home' | 'retract'; reason: MotionReason }>
export type Trace = {
  commandType: string
  key?: string
  // Planned display endpoints, separate from command parameters. Only a
  // succeeded trace commits the endpoint to the device.
  motion?: Readonly<{ start: Readonly<RigPose>; end: Readonly<RigPose>; intent?: MotionIntent; route?: SurfaceRoute }>
  params: Readonly<TraceFields>
  result?: Readonly<TraceFields>
  status: 'succeeded' | 'failed' | 'cancelled'
  error?: string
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
  ...annotationCommands,
  ...indicatorCommands,
  'robot/moveAxesTo', 'robot/moveAxesRelative',
  'moveLabware',
  'pickUpTip',
  'dropTip',
  'moveToWell',
  'waitForDuration',
  'createTimer',
  'waitForTasks',
  'comment',
  'setRailLights',
  'setStatusBar',
  'identifyModule',
  'home',
  'retractAxis',
  'calibration/moveToMaintenancePosition',
])
type Service = 'front' | 'front96' | 'lower96'
export type Command = {
  commandType: string
  frames?: readonly Indicator[]
  repetitions?: number
  axes?: Readonly<Record<string, number>>
  homeAxes?: readonly RigAxis[]
  axis?: SlideAxis
  skipIfMountPositionOk?: 'left' | 'right' | 'extension'
  animation?: StatusBarAnimation
  model?: string
  start?: boolean
  color?: string | null
  speed?: number
  key?: string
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

export function durationOf(step: Step) {
  if (step.kind === 'axes') return step.path.duration
  if ('plan' in step) return step.plan.duration
  return step.duration
}

// Synchronous planning. Mutations are deferred to the engine's commit point.
export function planHardwareCommand(state: DeviceState, clock: SimulationClock, command: Command, runId?: string) {
  const { commandType, id, position } = command
  const target = id === undefined ? undefined : state.devices.byId(id)
  if (id !== undefined && !target) throw new CommandError('ModuleNotLoadedError')
  const linked = heads.includes(state.assembly.left?.part ?? '')
  const steps: Step[] = []
  const params: TraceFields = {}
  let nextPose = state.pose
  let resetLocations = false
  let nextDoor = state.door
  let changes: MechanicalState | undefined
  let result: string | undefined
  let nextSlot = state.lastSlot
  let intent: MotionIntent | undefined
  let nextSurface: SurfaceReference | undefined
  let route: SurfaceRoute | undefined
  const move = (name: 'home' | 'retract' | Service, reason: MotionReason, selection?: readonly RigAxis[]) => {
    const path = travel(nextPose, name, linked, linked, selection)
    if (name === 'home') {
      // A filtered home may leave the active slide inside a visible shell.
      // Sweep X then Y at the height actually selected by the vertical axes.
      const raised = { ...path.end, x: nextPose.x, y: nextPose.y }
      const across = { ...raised, x: path.end.x }
      if (raised.x !== across.x) checkTipPath(state.devices, across, undefined, raised)
      if (across.y !== path.end.y) checkTipPath(state.devices, path.end, undefined, across)
    }
    intent = Object.freeze({ kind: name === 'retract' ? 'retract' : 'home', reason })
    if (path.duration) steps.push({ kind: 'axes', path })
    nextPose = path.end
    nextSlot = undefined
    resetLocations = true
    return nextPose
  }
  const axes = (end: RigPose) => {
    if (command.speed !== undefined && (!Number.isFinite(command.speed) || command.speed <= 0))
      throw new CommandError('InvalidSpeed')
    const path = leg(nextPose, end, linked, command.speed)
    if (path && !Number.isFinite(path.duration)) throw new CommandError('InvalidSpeed')
    if (path) steps.push({ kind: 'axes', path: { ...path, end } })
    nextPose = end
    resetLocations = true
  }
  const startPreview = () => move('retract', 'tool')
  const visit = (tool: Device, ware: Labware, well: string, nozzle: string) => {
    if (state.surface?.toolId !== tool.id && (nextPose.left || nextPose.right || nextPose.extension))
      startPreview()
    const path = surfacePath(state.devices, tool, ware, well, nozzle, nextPose, state.surface)
    for (const end of path.endpoints) axes(end)
    nextSlot = base(ware.mount)
    nextSurface = path.reference
    route = path.route
    params.contact = path.contact
  }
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
        result = clock.create(duration, runId)
      }
    else steps.push({ kind: 'wait', duration })
  } else if (commandType === 'waitForTasks') {
    if (!Array.isArray(command.taskIds) || id !== undefined) throw new CommandError('InvalidTasks')
    const duration = clock.remaining(command.taskIds, runId)
    params.task_ids = Object.freeze([...command.taskIds])
    steps.push({ kind: 'wait', duration })
  } else if (commandType === 'robot/moveAxesTo' || commandType === 'robot/moveAxesRelative') {
    // Public XY coordinates describe the carriage. The mesh stores offsets
    // from its authored home. Leave the vertical slides completely alone.
    const map = command.axes
    if (target || !map || !Object.keys(map).length ||
        Object.keys(map).some(k => (k !== 'X' && k !== 'Y') || !Number.isFinite(map[k])))
      throw new CommandError('UnsupportedAxisMap')
    if (nextPose.left || nextPose.right || nextPose.extension) throw new CommandError('UnretractedAxis')
    const relative = commandType === 'robot/moveAxesRelative'
    const [x] = hardware.mounts.carriage, [, y] = hardware.mounts.gantry
    const end = {...nextPose,
      x: map.X === undefined ? nextPose.x : relative ? nextPose.x + map.X : map.X - x,
      y: map.Y === undefined ? nextPose.y : relative ? nextPose.y + map.Y : map.Y - y,
    }
    if (end.x > 0 || end.y > 0 || end.x < -x || end.y < -y) throw new CommandError('OutOfBounds')
    checkTipPath(state.devices, end, undefined, nextPose)
    Object.assign(params, map)
    if (command.speed !== undefined) params.speed = command.speed
    axes(end)
    nextSlot = undefined
  } else if (annotationCommands.includes(commandType)) {
    if (!target || target.definition?.kind !== 'pipette') throw new CommandError('InstrumentNotLoadedError')
    const held = state.devices.spatial.heldTips(target)
    if (held.length !== 1) throw new CommandError(held.length ? 'UnsupportedVirtualGroup' : 'TipNotAttached')
    const withWell = ['aspirate','dispense','blowout'].includes(commandType)
    const ware = command.slot && state.devices.spatial.labware(command.slot)
    const entry = ware && command.well && ware.wells_by_name()[command.well]
    if (withWell && (!entry || !ware || ware.is_tiprack || ware.children.length || !entry.valid))
      throw new CommandError('InvalidWell')
    if (!withWell && (command.slot || command.well)) throw new CommandError('UnexpectedWell')
    const well = entry ? state.annotations.well(entry, runId) : undefined
    const annotation = state.annotations.plan(commandType, target, held[0].tip.id, command.value, well)
    if (well) {
      visit(target, well.parent.physical, well.well_name, held[0].nozzle)
      Object.assign(params, {labwareId:well.parent.id, well:well.well_name})
    }
    steps.push({kind:'wait', duration:250})
    params.pipetteId = target.id
    if (command.value !== undefined) params.volume = command.value
    sideEffect = annotation.commit
  } else if (commandType === 'moveLabware') {
    if (!target || !command.destination) throw new CommandError('InvalidDestination')
    // The Gen2 lifter branch requests full home. Other transfers only
    // withdraw vertical mounts before approaching the object from here.
    const lifter = target.mount.endsWith('+') && state.devices.at(base(target.mount))?.part === 'cycler'
    const start = lifter ? move('home', 'cycler-lifter') : move('retract', 'carry')
    const plan = planCarry(state.devices, target.id, command.destination, start)
    state.validateAssembly(plan.next)
    nextPose = plan.end
    params.labwareId = target.id
    params.to = command.destination
    steps.push({ kind: 'carry', plan })
    sideEffect = () => {
      state.replace(plan.next)
      state.devices.commit(state.devices.byId(plan.gripId)!, {
        jawWidthMm: plan.at(plan.duration).jawWidthMm,
      })
    }
  } else if (commandType === 'moveToWell') {
    const { slot, well, nozzle } = command
    if (!target || target.definition?.kind !== 'pipette' || !nozzle || !isNozzle(target, nozzle))
      throw new CommandError('InvalidNozzle')
    if (!slot || !/^[A-D][123]\+*$/.test(slot) || !well)
      throw new CommandError('InvalidWell')
    const ware = state.devices.spatial.labware(slot)
    if (!ware || ware.children.length || !Object.hasOwn(ware.wells_by_name(), well))
      throw new CommandError('InvalidWell')
    if (ware.is_tiprack || !ware.sizeMm) {
      // No surface model for these objects. Keep a raised XY marker only.
      const start = startPreview()
      const marker = state.devices.spatial.anchorMm(target, nozzle, home)!
      const [x, y] = ware.wells_by_name()[well].worldMm(home)
      const end = { ...home, x: x - marker[0], y: y - marker[1] }
      checkTipPath(state.devices, end, undefined, start)
      axes(end)
      nextSlot = base(slot)
      params.contact = 'hover:unverified'
    } else visit(target, ware, well, nozzle)
    Object.assign(params, { pipetteId: target.id, labwareId: ware.id, well, nozzle })
  } else if (commandType === 'dropTip' && command.destination !== undefined) {
    if (!target || command.slot || command.well) throw new CommandError('InvalidTipTarget')
    const plan = planDiscard(state.devices, target.id, command.destination, startPreview())
    Object.assign(params, {
      pipetteId: target.id,
      destination: command.destination,
      count: plan.matches.length,
    })
    const { commit, ...preview } = plan
    steps.push({ kind: 'discard', plan: Object.freeze(preview) })
    nextPose = plan.end
    nextSlot = base(command.destination)
    sideEffect = commit
  } else if (commandType === 'pickUpTip' || commandType === 'dropTip') {
    if (!target || !command.slot || !command.well || !command.nozzle)
      throw new CommandError('InvalidTipTarget')
    const plan = planTip(
      state.devices,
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
    const { commit, ...preview } = plan
    steps.push({ kind: 'tip', plan: Object.freeze(preview) })
    sideEffect = commit
  } else if (indicatorCommands.some(name => name === commandType)) {
    if (!target) throw new CommandError('ModuleNotLoadedError')
    const apply = state.indicators.prepare(target,commandType,command.frames,command.repetitions)
    params.moduleId = target.id
    params.steps = command.frames?.length ?? 0
    params.repetitions = command.repetitions ?? 1
    sideEffect = () => {
      result = apply(state.devices,clock,runId)
      if (commandType === 'vacuumModule/stopVacuum')
        state.devices.commit(target,{pumpMode:'off',pumpIndicator:null})
    }
  } else if (moduleCommands.includes(commandType)) {
    if (target && state.indicators.view(target) && (commandType.startsWith('vacuumModule/') ||
        (commandType.startsWith('thermocycler/') && commandType.includes('Block') && !commandType.endsWith('deactivateBlock'))))
      throw new CommandError('ModuleBusy')
    const effect = state.effects.plan(commandType, target, command.value, clock.now)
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
    // A background task belongs to the run that issued this command. Start
    // it at commit, after any visible pre-motion, on the same clock as its
    // display effect. A superseding command invalidates only that channel.
    sideEffect = () => {
      if (commandType === 'thermocycler/deactivateBlock') state.indicators.cancel(target!)
      const id = effect.taskDuration === undefined ? undefined : clock.create(effect.taskDuration, runId)
      effect.commit?.(clock.now, id ? () => clock.cancel(id) : undefined)
      result = id
    }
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
      state.lights = on
    }
  } else if (commandType === 'identifyModule') {
    const { model, start, color } = command
    if (target?.definition?.kind !== 'module') throw new CommandError('ModuleNotLoadedError')
    if (target.model !== model) throw new CommandError('WrongModuleTypeError')
    if (model !== 'flexStackerModuleV1' && model !== 'vacuumModuleV1')
      throw new CommandError('UnsupportedCommand', commandType)
    if (typeof start !== 'boolean' || (color != null && typeof color !== 'string'))
      throw new CommandError('InvalidCommand')
    Object.assign(params, { moduleId: target.id, model, start })
    if (color !== undefined) params.color = color
    sideEffect = () => state.identify(target, start, color, clock.now)
  } else if (commandType === 'setStatusBar') {
    const { animation } = command
    if (id !== undefined || !animation || !['idle', 'confirm', 'updating', 'disco', 'off'].includes(animation))
      throw new CommandError('InvalidStatusBarAnimation')
    params.animation = animation
    sideEffect = () => {
      state.statusBarAnimation = animation
      state.statusBarRevision++
    }
  } else if (commandType === 'retractAxis') {
    if (id !== undefined) throw new CommandError('InvalidTarget')
    const { axis } = command
    if (axis !== 'leftZ' && axis !== 'rightZ' && axis !== 'extensionZ')
      throw new CommandError('UnsupportedAxis')
    params.axis = axis
    move('retract', 'explicit', [axis])
  } else if (commandType === 'home' || commandType === 'calibration/moveToMaintenancePosition') {
    if (id !== undefined) throw new CommandError('InvalidTarget')
    if (commandType === 'home') {
      const { homeAxes } = command
      if (command.axes !== undefined || command.axis !== undefined) throw new CommandError('InvalidHomeAxes')
      if (homeAxes !== undefined) {
        if (!Array.isArray(homeAxes) || [...homeAxes].some(a => !rigAxes.includes(a)))
          throw new CommandError('InvalidHomeAxes')
        params.axes = Object.freeze([...homeAxes])
      }
      const mount = command.skipIfMountPositionOk
      if (mount !== undefined) {
        if (mount !== 'left' && mount !== 'right' && mount !== 'extension')
          throw new CommandError('InvalidMount')
        params.skipIfMountPositionOk = mount
      }
      // A committed virtual pose is already localized. A stale target
      // reference alone does not mean the physical position is unknown.
      if (mount && [nextPose.x, nextPose.y, nextPose[mount]].every(Number.isFinite)) {
        // HomeImplementation clears location references even if motion is skipped.
        nextSlot = undefined
        resetLocations = true
      } else move('home', 'explicit', homeAxes)
    } else {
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
      steps.push({ kind: 'joint', joint: 'door', from: state.door, to: nextDoor, duration: 1950 })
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
        const grip = state.devices.at('extension')
        if (!grip || grip.part !== 'grip') throw new CommandError('GripperNotAttached')
        if (!open && state.devices.at(target.mount + '+')) throw new CommandError('OccupiedReader')
        changes = { is_lid_on: !open }
      } else {
        to = target.joints.jaws.rangeMm![Number(open)]
        changes = { jawWidthMm: to }
      }
      const from = jointValue(target)
      if (from !== to && part === 'reader') {
        const initial = state.devices.at('extension')!.state.jawWidthMm!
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
    if (target && (commandType === 'dropTip' || commandType === 'pickUpTip')) state.annotations.remove(target)
    if (target && changes) state.devices.commit(target, changes)
    if (target?.part === 'reader' && steps.some((s) => s.kind === 'reader')) {
      const grip = state.devices.at('extension')!
      state.devices.commit(grip, { jawWidthMm: grip.joints.jaws.rangeMm![0] })
    }
    state.commitMotion(nextPose, nextDoor, nextSlot, resetLocations, nextSurface)
  }
  const trace: Trace = { commandType, params: Object.freeze(params), status: 'succeeded' }
  if (command.key !== undefined) trace.key = command.key
  if (intent || route || steps.some((s) => s.kind === 'axes' || 'plan' in s))
    trace.motion = Object.freeze({
      intent,
      ...(route && { route }),
      start: Object.freeze({ ...state.pose }),
      end: Object.freeze({ ...nextPose }),
    })
  return {
    trace, steps, duration: steps.reduce((sum, step) => sum + durationOf(step), 0),
    commit() {
      commit()
      if (commandType === 'createTimer')
        trace.result = Object.freeze({ task_id: result!, time: params.time })
      else if (result && (moduleCommands.includes(commandType) || indicatorCommands.some(n => n === commandType))) trace.result = Object.freeze({ task_id: result })
      else if (commandType === 'waitForTasks') trace.result = Object.freeze({ task_ids: params.task_ids })
      // OpenLabwareLatchResult reports the decision, even if the selected
      // mounts were already raised and there was no animation to play.
      else if (commandType === 'heaterShaker/openLabwareLatch')
        trace.result = Object.freeze({ pipetteRetracted: intent?.reason === 'latch' })
      else if ([
        'comment', 'waitForDuration', 'setRailLights', 'setStatusBar', 'home', 'retractAxis',
        'thermocycler/closeLid', 'thermocycler/openLid', 'heaterShaker/closeLabwareLatch',
        'absorbanceReader/openLid', 'absorbanceReader/closeLid',
        'identifyModule',
      ].includes(commandType))
        trace.result = Object.freeze({})
      return result
    },
  }
}
