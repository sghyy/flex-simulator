import { Device, Devices, definitionFor, robotGeometry } from '../runtime/devices.ts'
import { change, type Assembly, type Change } from '../runtime/assembly.ts'
import { CommandError, Engine, type Command, type Projection } from '../engine/engine.ts'
import type { Task as ClockTask } from '../engine/clock.ts'
import { RunSession } from '../runner/runSession.ts'
export { RunSession }
export { Labware, Well, Tip } from '../runtime/spatial.ts'
import type { Labware, Well } from '../runtime/spatial.ts'
import {
  planHardware,
  type HardwareDifference,
  type RunRequirements,
  type RunStrategy,
} from '../runtime/runSetup.ts'

export type RunPreparation = {
  readonly strategy: RunStrategy
  /** Differences at the time the request was made, including displaced items. */
  readonly changes: readonly HardwareDifference[]
} & (
  | { ready: false; changed: false; context?: never }
  | { ready: true; changed: boolean; context: ProtocolContext; session: RunSession }
)
type LayoutCommit = (initial: Assembly, next: Assembly) => Promise<boolean>

// Handles reference a committed instance. Neither a slot nor a USB number is
// sufficient identity: replacing a part must invalidate an old method handle.
export class ModuleContext extends Device {
  protected readonly engine: Engine
  constructor(engine: Engine, tree: Devices, id: string, part: string) {
    super(tree, id, part)
    this.engine = engine
  }
  // The stacker's physical fixture is mounted in column 3, while its module
  // address is in column 4. A magnetic block may occupy column 3 independently.
  get moduleSlot() {
    return this.part === 'stacker' ? this.mount[0] + '4' : this.mount
  }
  get serial_number() {
    return this.id
  }
  protected async run(commandType: string, fields: Partial<Command> = {}) {
    if (!this.valid) throw new CommandError('ModuleNotLoadedError')
    return this.engine.execute({ ...fields, commandType, id: this.id })
  }
}
export class TemperatureModuleContext extends ModuleContext {
  get status() {
    return this.state.temperatureStatus ?? 'idle'
  }
  get target() {
    return this.state.targetTemperature ?? null
  }
  async start_set_temperature({ celsius }: { celsius: number }) {
    await this.run('temperatureModule/setTargetTemperature', { value: celsius })
  }
  async await_temperature() {
    await this.run('temperatureModule/waitForTemperature')
  }
  async set_temperature(options: { celsius: number }) {
    await this.start_set_temperature(options)
    await this.await_temperature()
  }
  async deactivate() {
    await this.run('temperatureModule/deactivate')
  }
}
export class ThermocyclerContext extends ModuleContext {
  get block_target_temperature() {
    return this.state.targetTemperature ?? null
  }
  get block_temperature_status() {
    return this.state.temperatureStatus ?? 'idle'
  }
  get lid_target_temperature() {
    return this.state.lidTarget ?? null
  }
  get lid_temperature_status() {
    return this.state.lidTemperatureStatus ?? 'idle'
  }
  async start_set_block_temperature({ temperature }: { temperature: number }) {
    await this.run('thermocycler/setTargetBlockTemperature', { value: temperature })
  }
  async start_set_lid_temperature({ temperature }: { temperature: number }) {
    await this.run('thermocycler/setTargetLidTemperature', { value: temperature })
  }
  async set_block_temperature(options: { temperature: number }) {
    await this.start_set_block_temperature(options)
    await this.run('thermocycler/waitForBlockTemperature')
  }
  async set_lid_temperature(options: { temperature: number }) {
    await this.start_set_lid_temperature(options)
    await this.run('thermocycler/waitForLidTemperature')
  }
  async deactivate_block() {
    await this.run('thermocycler/deactivateBlock')
  }
  async deactivate_lid() {
    await this.run('thermocycler/deactivateLid')
  }
  async deactivate() {
    await this.deactivate_block()
    await this.deactivate_lid()
  }
  get lid_position() {
    return this.state.lid_position
  }
  async open_lid() {
    return this.run('thermocycler/openLid')
  }
  async close_lid() {
    return this.run('thermocycler/closeLid')
  }
}
export class HeaterShakerContext extends ModuleContext {
  get current_speed() {
    return this.state.shakeSpeedRpm ?? 0
  }
  get target_speed() {
    return this.current_speed || null
  }
  get speed_status() {
    return this.current_speed ? 'holding' : 'idle'
  }
  get temperature_status() {
    return this.state.temperatureStatus ?? 'idle'
  }
  get target_temperature() {
    return this.state.targetTemperature ?? null
  }
  async set_shake_speed({ rpm }: { rpm: number }) {
    await this.run('heaterShaker/setShakeSpeed', { value: rpm })
  }
  async set_and_wait_for_shake_speed({ rpm }: { rpm: number }) {
    await this.run('heaterShaker/setAndWaitForShakeSpeed', { value: rpm })
  }
  async deactivate_shaker() {
    await this.run('heaterShaker/deactivateShaker')
  }
  async set_target_temperature({ celsius }: { celsius: number }) {
    await this.run('heaterShaker/setTargetTemperature', { value: celsius })
  }
  async wait_for_temperature() {
    await this.run('heaterShaker/waitForTemperature')
  }
  async set_and_wait_for_temperature(options: { celsius: number }) {
    await this.set_target_temperature(options)
    await this.wait_for_temperature()
  }
  async deactivate_heater() {
    await this.run('heaterShaker/deactivateHeater')
  }
  get labware_latch_status() {
    return this.state.labware_latch_status
  }
  async open_labware_latch() {
    await this.run('heaterShaker/openLabwareLatch')
  }
  async close_labware_latch() {
    await this.run('heaterShaker/closeLabwareLatch')
  }
}
export class AbsorbanceReaderContext extends ModuleContext {
  get is_lid_on() {
    return this.state.is_lid_on
  }
  async open_lid() {
    await this.run('absorbanceReader/openLid')
  }
  async close_lid() {
    await this.run('absorbanceReader/closeLid')
  }
}

export class MagneticBlockContext extends ModuleContext {}
export class FlexStackerContext extends ModuleContext {
  get_stored_labware() {
    return this.tree.spatial.labware(this.moduleSlot)
  }
}
export class VacuumModuleContext extends ModuleContext {
  get vent_open() {
    return this.state.ventOpen
  }
  async open_vent() {
    await this.run('vacuumModule/openVent')
  }
  async close_vent() {
    await this.run('vacuumModule/closeVent')
  }
}

type TipSelection = { nozzle?: string; layout?: string }
export class InstrumentContext extends Device {
  protected readonly engine: Engine
  constructor(engine: Engine, tree: Devices, id: string, part: string) {
    super(tree, id, part)
    this.engine = engine
  }
  get channels() {
    return this.part.startsWith('head') ? 96 : this.part.startsWith('eight') ? 8 : 1
  }
  get name() {
    return this.model
  }
  private tip(nozzle: string) {
    const device = this.tree.byId(this.id)
    if (!this.valid || !device) throw new CommandError('InstrumentNotLoadedError')
    return this.tree.spatial.tipAt(device, nozzle)
  }
  private held() {
    const device = this.tree.byId(this.id)
    if (!this.valid || !device) throw new CommandError('InstrumentNotLoadedError')
    return this.tree.spatial.heldTips(device)
  }
  get has_tip() {
    return this.held().length > 0
  }
  current_tip_source_well() {
    return this.held()[0]?.tip.origin ?? null
  }
  private location(well: Well, nozzle: string) {
    if (
      !well?.valid ||
      this.tree.spatial.labware(well.parent.mount) !== well.parent ||
      well.parent.wells_by_name()[well.well_name] !== well
    )
      throw new CommandError('InvalidWell')
    return { slot: well.parent.mount, well: well.well_name, nozzle }
  }
  // A named mesh layout describes one atomic group. In the absence of a
  // selection, all registered nozzles on the mounted model participate.
  async pick_up_tip(location: Well, { nozzle, layout }: TipSelection = {}) {
    const layouts = this.definition?.nozzleLayouts
    if (layout !== undefined && (typeof layout !== 'string' || !layouts || !Object.hasOwn(layouts, layout)))
      throw new CommandError('UnknownNozzleLayout')
    const anchor = nozzle ?? (layout?.startsWith('H1to') ? 'H1' : layout ? layouts?.[layout][0] : 'A1')
    await this.run('pickUpTip', { ...this.location(location, anchor ?? 'A1'), layout })
    return this
  }
  async drop_tip(location: Well, { nozzle, layout }: TipSelection = {}) {
    const anchor = nozzle ?? this.held().find((m) => m.tip.origin === location)?.nozzle
    if (!anchor || !location || this.tip(anchor)?.origin !== location)
      throw new CommandError('UnsupportedTipDestination')
    await this.run('dropTip', { ...this.location(location, anchor), layout })
    return this
  }
  async return_tip({ nozzle, layout }: TipSelection = {}) {
    const anchor = nozzle ?? this.held()[0]?.nozzle
    if (!anchor) throw new CommandError('TipNotAttached')
    const location = this.tip(anchor)?.origin
    if (!location) throw new CommandError('TipNotAttached')
    return this.drop_tip(location, { nozzle: anchor, layout })
  }
  // Preview horizontal alignment only, at the retracted height.
  async move_to(location: Well, { nozzle = 'A1' } = {}) {
    await this.run('moveToWell', this.location(location, nozzle))
    return this
  }
  get active_channels() {
    return this.held().length || this.channels
  }
  protected async run(commandType: string, fields: Partial<Command> = {}) {
    if (!this.valid) throw new CommandError('InstrumentNotLoadedError')
    return this.engine.execute({ ...fields, commandType, id: this.id })
  }
}
const contexts: Record<string, typeof ModuleContext> = {
  magnetic: MagneticBlockContext,
  stacker: FlexStackerContext,
  temperature: TemperatureModuleContext,
  vacuum: VacuumModuleContext,
  cycler: ThermocyclerContext,
  shaker: HeaterShakerContext,
  reader: AbsorbanceReaderContext,
}
export class RobotContext {
  private readonly engine: Engine
  private readonly session?: RunSession
  constructor(engine: Engine, session?: RunSession) {
    this.engine = engine
    this.session = session
  }
  private perform(command: Command) {
    return this.session ? this.session.execute(command) : this.engine.execute(command)
  }
  get definition() {
    return definitionFor('robot')
  }
  get anchors() {
    return robotGeometry.anchors
  }
  get joints() {
    return robotGeometry.joints
  }
  get position() {
    return this.engine.motion
  }
  home() {
    return this.perform({ commandType: 'home' })
  }
  maintenance(position: 'front' | 'front96' | 'lower96') {
    return this.perform({ commandType: 'calibration/moveToMaintenancePosition', position })
  }
  open_door() {
    return this.perform({ commandType: 'simulator/openDoor' })
  }
  close_door() {
    return this.perform({ commandType: 'simulator/closeDoor' })
  }
  open_gripper_jaw() {
    return this.jaw('robot/openGripperJaw')
  }
  close_gripper_jaw() {
    return this.jaw('robot/closeGripperJaw')
  }
  private async jaw(commandType: string) {
    const grip = this.engine.devices.at('extension')
    if (!grip) throw new CommandError('GripperNotAttached')
    await this.perform({ commandType, id: grip.id })
  }
}

export class Flex {
  readonly engine: Engine
  readonly robot: RobotContext
  private commitLayout?: LayoutCommit
  private preparing = false
  private prepared?: RunSession
  // A detached view of one instant. Session bindings do not imply installation.
  snapshot() {
    const run = this.prepared
    return Object.freeze({
      ...this.engine.snapshot(),
      run: run && Object.freeze({
        id: run.id,
        status: run.status,
        bindings: Object.freeze(run.bindings),
        commands: Object.freeze(run.history),
      }),
    })
  }
  get runSession() {
    return this.prepared
  }
  invalidatePreparation() {
    if (this.preparing) throw new CommandError('DeviceBusy')
    this.prepared?.invalidate()
  }
  constructor(assembly: Assembly = {}, projection?: Projection) {
    const tree = new Devices((registry, id, part) => {
      if (definitionFor(part)?.kind === 'pipette')
        return new InstrumentContext(this.engine, registry, id, part)
      const context = contexts[part.startsWith('vacuum') ? 'vacuum' : part]
      if (context) return new context(this.engine, registry, id, part)
      if (definitionFor(part)?.kind === 'module') return new ModuleContext(this.engine, registry, id, part)
      return new Device(registry, id, part)
    })
    this.engine = new Engine(tree, projection)
    this.robot = new RobotContext(this.engine)
    this.engine.reconcile(assembly)
    // A rendered device must go through the application's loading and undo transaction.
    if (!projection)
      this.commitLayout = async (_, next) => {
        const edit = this.engine.prepareLayout(next)
        try {
          edit.commit()
          return true
        } finally {
          edit.close()
        }
      }
  }
  get assembly() {
    return this.engine.assembly
  }
  get deck() {
    return this.engine.devices.deck
  }
  get modules() {
    return this.engine.devices.modules as ModuleContext[]
  }
  get gripper() {
    return this.engine.devices.at('extension')
  }
  get pipettes() {
    return { left: this.engine.devices.at('left'), right: this.engine.devices.at('right') }
  }
  createProtocolContext() {
    return new ProtocolContext(this)
  }
  bindLayoutCommit(commit: LayoutCommit) {
    this.commitLayout = commit
  }
  // Apply the exact snapshot that the operator reviewed, including nested
  // props. Keep loading, identity checks and undo shared with hardware setup.
  async applyProtocolLayout(initial: Assembly, next: Assembly) {
    if (this.preparing || this.engine.blocked) throw new CommandError('DeviceBusy')
    if (initial !== this.assembly) throw new CommandError('StaleLayout')
    this.invalidatePreparation()
    this.engine.validateAssembly(next)
    this.preparing = true
    try {
      if (!this.commitLayout || !(await this.commitLayout(initial, next)) || this.assembly !== next)
        throw new CommandError('LayoutNotApplied')
    } finally {
      this.preparing = false
    }
  }
  // Selection of a preparation policy belongs to the run, never to load_*.
  // A caller that has shown a preview must pass the snapshot it displayed.
  async prepareRun(
    target: RunRequirements,
    strategy: RunStrategy = 'verify',
    expected: Assembly = this.assembly,
  ): Promise<RunPreparation> {
    if (strategy !== 'verify' && strategy !== 'simulate') throw new CommandError('InvalidRunStrategy')
    if (this.preparing || this.engine.blocked) throw new CommandError('DeviceBusy')
    if (expected !== this.assembly) throw new CommandError('StaleLayout')
    this.invalidatePreparation()
    const { initial, next, ready, changes } = planHardware(expected, target)
    if (!ready) {
      if (strategy === 'verify') return { strategy, changes, ready: false, changed: false }
      await this.applyProtocolLayout(initial, next)
    }
    const session = new RunSession(this.engine, (owner) => new ProtocolContext(this, owner))
    this.prepared = session
    // The 0.7 live context preserves object identity for interactive callers.
    // Formal runs use session.context with run-bound handles and a queue.
    return { strategy, changes, ready: true, changed: !ready, context: this.createProtocolContext(), session }
  }
  // Both the UI transaction and headless callers use this same reducer.
  prepare(command: Change | { kind: 'usb'; slot: string; port: number }) {
    if (this.engine.busy || this.engine.reserved || this.preparing) throw new CommandError('DeviceBusy')
    const next = change(this.assembly, command)
    this.engine.validateAssembly(next)
    return next
  }
}

// Timestamps are virtual milliseconds relative to the device clock.
const taskOwners = new WeakMap<Task, ClockTask>()
export class Task {
  constructor(data: ClockTask) {
    taskOwners.set(this, data)
    Object.freeze(this)
  }
  get id() {
    return taskOwners.get(this)!.id
  }
  get created_at() {
    return taskOwners.get(this)!.start
  }
  get started() {
    return true
  }
  get done() {
    return taskOwners.get(this)!.status === 'completed'
  }
  get cancelled() {
    return taskOwners.get(this)!.status === 'cancelled'
  }
  get finished_at() {
    return this.done ? taskOwners.get(this)!.end : null
  }
}

export class ProtocolContext {
  readonly api_version = '2.31'
  private readonly flex: Flex
  private readonly modules = new Map<string, ModuleContext>()
  private readonly instruments = new Map<string, InstrumentContext>()
  private readonly labwares = new Map<string, Labware>()
  private readonly session?: RunSession
  readonly robot: RobotContext
  constructor(flex: Flex, session?: RunSession) {
    this.flex = flex
    this.session = session
    this.robot = session ? new RobotContext(flex.engine, session) : flex.robot
  }
  private scoped<T extends Device>(device: T, slot: string, existing?: T): T {
    const session = this.session
    if (!session) return device
    session.bind(device, slot)
    if (existing?.id === device.id && existing.valid) return existing
    // Keep the registry's hardware object unique while scoping method dispatch
    // and lifetime to this particular run.
    return new Proxy(device, {
      get(target, key, receiver) {
        if (key === 'valid') return !session.done && target.valid
        if (key === 'run')
          return (commandType: string, fields = {}) =>
            session.execute({ ...fields, commandType, id: target.id })
        const value = Reflect.get(target, key, target)
        if (typeof value === 'function') return value.bind(receiver)
        return value
      },
    })
  }
  private dispatch(command: Command) {
    return this.session ? this.session.execute(command) : this.flex.engine.execute(command)
  }
  get deck() {
    return this.flex.deck
  }
  get rail_lights_on() {
    return this.flex.engine.railLights
  }
  get door_closed() {
    return this.flex.engine.motion.door === 0
  }
  is_simulating() {
    return true
  }
  async set_rail_lights(on: boolean) {
    await this.dispatch({ commandType: 'setRailLights', on })
  }
  async delay({ seconds = 0, minutes = 0, msg }: { seconds?: number; minutes?: number; msg?: string } = {}) {
    if (!Number.isFinite(seconds) || !Number.isFinite(minutes) || seconds < 0 || minutes < 0)
      throw new CommandError('InvalidDuration')
    await this.dispatch({
      commandType: 'waitForDuration',
      durationMs: seconds * 1000 + minutes * 60000,
      ...(msg === undefined ? {} : { message: msg }),
    })
  }
  async create_timer({ seconds }: { seconds: number }) {
    const id = await this.dispatch({ commandType: 'createTimer', durationMs: seconds * 1000 })
    const timer = id && this.flex.engine.clock.task(id)
    if (!timer) throw new CommandError('ExpiredTimer')
    return new Task(timer)
  }
  async wait_for_tasks(tasks: readonly Task[]) {
    if (
      !Array.isArray(tasks) ||
      tasks.some((t) => !(t instanceof Task) || taskOwners.get(t) !== this.flex.engine.clock.task(t.id))
    )
      throw new CommandError('InvalidTasks')
    await this.dispatch({ commandType: 'waitForTasks', taskIds: tasks.map((t) => t.id) })
  }
  async comment(message: string) {
    await this.dispatch({ commandType: 'comment', message })
  }
  async pause(message = '') {
    if (!this.session) throw new CommandError('RunRequired')
    await this.session.execute({ commandType: 'waitForResume', message })
  }
  resume() {
    if (!this.session) throw new CommandError('RunRequired')
    this.session.resume()
  }
  get loaded_labwares() {
    if (this.session?.done) return {}
    return Object.fromEntries([...this.labwares.values()].filter((w) => w.valid).map((w) => [w.mount, w]))
  }
  load_labware(load_name: string, location: string) {
    const ware = this.flex.engine.devices.spatial.labware(location)
    if (!ware || (ware.device.part !== load_name && ware.load_name !== load_name))
      throw new CommandError('LabwareNotLoadedError')
    this.session?.bind(ware.device, location)
    this.labwares.set(ware.id, ware)
    return ware
  }
  async move_labware(labware: Labware, new_location: string, { use_gripper = true } = {}) {
    if (!use_gripper) throw new CommandError('ManualTransferUnsupported')
    if (!labware?.valid || this.labwares.get(labware.id) !== labware)
      throw new CommandError('LabwareNotLoadedError')
    await this.dispatch({ commandType: 'moveLabware', id: labware.id, destination: new_location })
  }
  async home() {
    await this.robot.home()
  }
  get loaded_modules() {
    return this.bindings(this.modules)
  }
  get loaded_instruments() {
    return this.bindings(this.instruments)
  }
  private bindings<T extends Device>(items: Map<string, T>) {
    return Object.fromEntries(
      [...items].filter(
        ([slot, d]) => d.valid && (d instanceof ModuleContext ? d.moduleSlot : d.mount) === slot,
      ),
    )
  }
  load_module(model: 'thermocyclerModuleV2', slot?: string): ThermocyclerContext
  load_module(model: 'heaterShakerModuleV1', slot: string): HeaterShakerContext
  load_module(model: 'absorbanceReaderV1', slot: string): AbsorbanceReaderContext
  load_module(model: 'temperatureModuleV2', slot: string): TemperatureModuleContext
  load_module(model: 'magneticBlockV1', slot: string): MagneticBlockContext
  load_module(model: 'flexStackerModuleV1', slot: string): FlexStackerContext
  load_module(model: 'vacuumModuleV1', slot: string): VacuumModuleContext
  load_module(model: string, slot?: string): ModuleContext
  load_module(model: string, slot?: string) {
    if (model === 'thermocyclerModuleV2') slot ??= 'B1'
    if (typeof slot !== 'string') throw new CommandError('ValueError', 'Invalid module slot')
    if (model === 'flexStackerModuleV1' && /^[A-D]4$/.test(slot)) slot = slot[0] + '3'
    if (!/^[A-D][123]$/.test(slot)) throw new CommandError('ValueError', 'Invalid module slot')
    const devices = this.flex.engine.devices
    const block = model === 'magneticBlockV1' ? devices.blockAt(slot) : undefined
    const item = block ?? devices.at(slot)
    if (!(item instanceof ModuleContext) || item.model !== model)
      throw new CommandError('ModuleNotLoadedError', 'Hardware does not match installed layout')
    const binding = this.scoped(item, item.moduleSlot, this.modules.get(item.moduleSlot))
    this.modules.set(item.moduleSlot, binding)
    return binding
  }
  load_instrument(model: string, mount: 'left' | 'right') {
    const tool = this.flex.pipettes[mount]
    if (!(tool instanceof InstrumentContext) || tool.model !== model)
      throw new CommandError('InstrumentNotLoadedError')
    const binding = this.scoped(tool, mount, this.instruments.get(mount))
    this.instruments.set(mount, binding)
    return binding
  }
}

export {
  memberCapability, commandCapability, requireMember, requireCommand,
  UnsupportedCapabilityError, guardedApi, memberNames, commandNames,
  type ApiContracts, type CommandContracts, type CommandByName,
} from '../core/capabilities.ts'
