import {frameOptions} from '../commands/capture.ts'
import type { DeviceRequest } from '../commands/request.ts'
import { Device, Devices, definitionFor, robotGeometry } from '../runtime/devices.ts'
import { change, type Assembly, type Change } from '../runtime/assembly.ts'
import { CommandError, Engine, type Command, type Projection } from '../engine/engine.ts'
import {
  moduleControl, Task, ownsTask, ModuleContext, MagneticBlockContext, FlexStackerContext, TemperatureModuleContext,
  VacuumModuleContext, ThermocyclerContext, HeaterShakerContext, AbsorbanceReaderContext,
} from './modules.ts'
import { API_VERSION, Liquid, type LiquidOptions } from './values.ts'
import { CSVContext, Parameters } from './parameters.ts'
import { TrashBin, WasteChute, GroupedSteps } from './accessories.ts'
import { Deck, slotName, labwareSlot, type DeckLocation } from './deck.ts'
export * from './modules.ts'
export * from './parameters.ts'
export * from './properties.ts'
export * from './accessories.ts'
export { API_VERSION, Liquid, Deck }
import { RunSession } from '../runner/runSession.ts'
export { RunSession }
export { Labware, Well, Tip, Point, Location } from '../runtime/spatial.ts'
import { Labware, Well, Location, matchDefinition, matchLids, type DefinitionInput, type StackRequest } from '../runtime/spatial.ts'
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
type ModuleOptions = { module_name: string; location?: DeckLocation | null; configuration?: string | null }
type InstrumentOptions = { instrument_name: string; mount?: string | null; tip_racks?: readonly Labware[] | null
  replace?: boolean; liquid_presence_detection?: boolean | null }
type WareOptions = { load_name: string; location: DeckLocation | object; label?: string | null; namespace?: string | null
  version?: number | null; adapter?: string | null; lid?: string | null; adapter_namespace?: string | null
  adapter_version?: number | null; lid_namespace?: string | null; lid_version?: number | null }
type MoveOptions = { labware: Labware; new_location: DeckLocation | object; use_gripper?: boolean
  pick_up_offset?: Readonly<Record<string, number>> | null; drop_offset?: Readonly<Record<string, number>> | null }
function address(location: DeckLocation | object) {
  if (typeof location === 'string' && /^[A-D][1-4]\++$/.test(location)) return location
  if (typeof location === 'object') throw new CommandError('UnsupportedLocation')
  return slotName(location)
}
type LayoutCommit = (initial: Assembly, next: Assembly) => Promise<boolean>

import { InstrumentContext, InstrumentPreferences, validateRacks } from './instrument.ts'
export { InstrumentContext, NozzleLayout } from './instrument.ts'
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
  private submit(request:DeviceRequest) {
    return this.session ? this.session.submit(request) : this.engine.submit(request)
  }
  private perform(command: Command) {
    return this.session ? this.session.execute(command) : this.engine.execute(command)
  }
  get api_version() { return API_VERSION }
  build_axis_map({axis_map}: {axis_map: Readonly<Record<string,number>>}) {
    if (!axis_map || typeof axis_map !== 'object' || Array.isArray(axis_map))
      throw new CommandError('IncorrectAxisError')
    const map: Record<string, number> = {}
    const linked = this.engine.devices.at('left')?.definition?.channels === 96
    for (const [axis, value] of Object.entries(axis_map)) {
      const name = axis.toUpperCase()
      if (!['X','Y','Z_L','Z_R','Z_G','P_L','P_R','G','Q'].includes(name) || !Number.isFinite(value) ||
        (linked ? name === 'Z_R' : name === 'Q') || Object.hasOwn(map, name))
        throw new CommandError('IncorrectAxisError')
      map[name] = value
    }
    return Object.freeze(map)
  }
  async move_axes_to({axis_map, critical_point, speed}: {
    axis_map:Readonly<Record<string,number>>; critical_point?:Readonly<Record<string,number>>|null; speed?:number|null
  }) {
    if (critical_point != null) throw new CommandError('UnsupportedOffset')
    await this.perform({commandType:'robot/moveAxesTo', axes:this.build_axis_map({axis_map}), speed:speed ?? undefined})
  }
  async move_axes_relative({axis_map, speed}: {axis_map:Readonly<Record<string,number>>; speed?:number|null}) {
    await this.perform({commandType:'robot/moveAxesRelative', axes:this.build_axis_map({axis_map}), speed:speed ?? undefined})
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
    return this.submit({ commandType: 'home', params:{} })
  }
  maintenance(position: 'front' | 'front96' | 'lower96') {
    return this.perform({ commandType: 'calibration/moveToMaintenancePosition', position })
  }
  open_door() {
    return this.submit({ commandType: 'simulator/openDoor', params:{} })
  }
  close_door() {
    return this.submit({ commandType: 'simulator/closeDoor', params:{} })
  }
  open_gripper_jaw() {
    return this.jaw('robot/openGripperJaw')
  }
  close_gripper_jaw({force}: {force?: number | null} = {}) {
    if (force != null) return Promise.reject(new CommandError('UnsupportedForce'))
    return this.jaw('robot/closeGripperJaw')
  }
  private async jaw(commandType: 'robot/openGripperJaw' | 'robot/closeGripperJaw') {
    const grip = this.engine.devices.at('extension')
    if (!grip) throw new CommandError('GripperNotAttached')
    await this.submit({commandType,params:{}})
  }
}

type CaptureOptions = { home_before?:boolean|null; filename?:string|null; resolution?:readonly [number,number]|null;
  zoom?:number|null; contrast?:number|null; brightness?:number|null; saturation?:number|null }
type CaptureFrame = (size?:readonly [number,number]) => Promise<Uint8Array>
export class Flex {
  private capture?: CaptureFrame
  bindFrameCapture(provider: CaptureFrame) { this.capture = provider }
  get frameCapture() { return this.capture }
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
        files: run.outputFiles,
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
  createProtocolContext(parameters?: Parameters) {
    return new ProtocolContext(this, undefined, parameters)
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
    parameters = new Parameters(),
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
    const session = new RunSession(this.engine, (owner) => new ProtocolContext(this, owner, parameters),this.frameCapture)
    this.prepared = session
    // The 0.7 live context preserves object identity for interactive callers.
    // Formal runs use session.context with run-bound handles and a queue.
    const flex = this
    let live:ProtocolContext | undefined
    return { strategy, changes, ready: true, changed: !ready, session,
      get context() { return live ??= flex.createProtocolContext(parameters) },
    }
  }
  // Both the UI transaction and headless callers use this same reducer.
  prepare(command: Change | { kind: 'usb'; slot: string; port: number }) {
    if (this.engine.busy || this.engine.reserved || this.preparing) throw new CommandError('DeviceBusy')
    const next = change(this.assembly, command)
    this.engine.validateAssembly(next)
    return next
  }
}

export class ProtocolContext {
  readonly api_version = API_VERSION
  private readonly flex: Flex
  private readonly modules = new Map<string, ModuleContext>()
  private readonly instruments = new Map<string, InstrumentContext>()
  private readonly labwares = new Map<string, Labware>()
  private readonly session?: RunSession
  readonly robot: RobotContext
  readonly deck: Deck
  private readonly inputs: Parameters
  private readonly files = new Map<string, CSVContext>()
  private readonly groups: GroupedSteps[] = []
  private readonly bins = new Map<string, TrashBin>()
  private chute?: WasteChute
  private cache: Location | null = null
  private cacheRevision = -1
  private cacheLayoutRevision = -1
  private readonly labwareViews = new WeakMap<Labware, Labware>()
  private readonly log: string[] = []
  private watching = true
  constructor(flex: Flex, session?: RunSession, parameters = new Parameters()) {
    this.inputs = parameters
    this.deck = new Deck(flex.engine.devices, item => {
      if (this.session?.done) return null
      if (item instanceof Labware) {
        const bound = this.labwares.get(item.id)
        return bound?.valid && bound.physical === item ? bound : null
      }
      return [...this.modules.values()].find(m => m.valid && m.id === item.id) ?? null
    })
    this.flex = flex
    this.session = session
    if (session?.active) {
      flex.engine.annotations.attach(session.id, ware => this.viewLabware(ware))
    } else if (session?.ready) {
      const detach = session.subscribe(() => {
        if (session.active) flex.engine.annotations.attach(session.id, ware => this.viewLabware(ware))
        if (session.active || session.done) detach()
      })
    }
    this.robot = session ? new RobotContext(flex.engine, session) : flex.robot
  }
  private scoped<T extends Device>(device: T, slot: string, existing?: T): T {
    const session = this.session
    if (!session) return device
    session.bind(device, slot)
    if (existing?.id === device.id && existing.valid) return existing
    // Keep the registry's hardware object unique while scoping method dispatch
    // and lifetime to this particular run.
    const context = this
    const preferences = device instanceof InstrumentContext ? new InstrumentPreferences() : undefined
    return new Proxy(device, {
      get(target, key, receiver) {
        if (key === 'preferences' && preferences) return preferences
        if (key === 'valid') return !session.done && target.valid
        if (key === 'labware' && target instanceof ModuleContext) {
          const item = target.labware
          return !session.done && item ? context.viewLabware(item) : null
        }
        if (key === 'current_tip_source_well' && target instanceof InstrumentContext)
          return () => {
            context.ensureOpen()
            const origin = target.current_tip_source_well()
            return origin ? context.viewLabware(origin.parent).wells()[origin.index] : null
          }
        if (key === 'bindLabware' && target instanceof ModuleContext)
          return (ware: Labware) => context.bindLabware(ware)
        if (key === 'run')
          return (commandType: string, fields:Partial<Command> = {}) => {
            const request=target instanceof ModuleContext ? moduleControl(target.id,commandType,fields) : undefined
            return context.dispatch(request ?? { ...fields, commandType, id: commandType === 'home' || commandType === 'waitForTasks' ? undefined : target.id })
          }
        const value = Reflect.get(target, key, preferences && key !== 'state' ? receiver : target)
        if (typeof value === 'function') return value.bind(receiver)
        return value
      },
    })
  }
  private ensureOpen() {
    if (this.session?.done) throw new CommandError('RunClosed')
  }
  private async dispatch(command: Command | DeviceRequest) {
    const result = 'params' in command
      ? await (this.session ? this.session.submit(command) : this.flex.engine.submit(command))
      : await (this.session ? this.session.execute(command) : this.flex.engine.execute(command))
    if (this.watching) {
      const prefix = this.groups.map(g => g.name + ' / ').join('')
      const message = 'params' in command
        ? ('message' in command.params ? command.params.message : undefined)
        : command.message
      this.log.push(prefix + (message || command.commandType))
    }
    return result
  }
  commands() { return Object.freeze(this.log.slice()) }
  async clear_commands() { this.log.length = 0; this.watching = true }
  async cleanup() { this.watching = false }
  get params() { return this.inputs }
  private readonly images = new Map<string, Uint8Array>()
  get captured_images() {
    if (this.session) return this.session.capturedImages
    return Object.freeze(Object.fromEntries([...this.images].map(([name,bytes]) => [name,bytes.slice()])))
  }
  async capture_image(options: CaptureOptions = {}) {
    this.ensureOpen()
    const snapshot = this.flex.frameCapture
    if (!snapshot) throw new CommandError('CameraUnavailable')
    if (this.session ? !this.session.active : this.flex.engine.blocked) throw new CommandError('DeviceBusy')
    const {resolution,filename,home_before,zoom,contrast,brightness,saturation} = options
    if ([zoom,contrast,brightness,saturation].some(v => v != null)) throw new CommandError('UnsupportedCameraOption')
    if (resolution && (resolution.length !== 2 || resolution.some(n => !Number.isInteger(n) || n < 1 || n > 4096)))
      throw new CommandError('InvalidResolution')
    if (this.session) {
      if (filename!=null && Object.hasOwn(this.session.capturedImages,filename)) throw new CommandError('InvalidFilename')
      const request={commandType:'captureImage' as const,params:{
        ...(resolution!=null && {resolution}),...(filename!=null && {fileName:filename}),
      }}
      frameOptions(request)
      if (home_before) await this.home()
      await this.session.submit(request)
      return
    }
    const key = filename ?? 'view-' + (this.images.size + 1) + '.png'
    if (!key.trim() || /[\\/\0]/.test(key) || this.images.has(key)) throw new CommandError('InvalidFilename')
    if (home_before) await this.home()
    const bytes = await snapshot(resolution ?? undefined)
    this.ensureOpen()
    if (!bytes.byteLength) throw new CommandError('CameraUnavailable')
    this.images.set(key, bytes.slice())
  }
  get bundled_data(): Readonly<Record<string, Uint8Array>> { return Object.freeze({}) }
  async create_csv(options: ConstructorParameters<typeof CSVContext>[0]) {
    this.ensureOpen()
    if (this.files.has(options.filename)) throw new CommandError('DuplicateFilename')
    const csv = new CSVContext(options)
    const session=this.session
    if (!session) {
      this.files.set(csv.filename,csv)
      return csv
    }
    const columns=options.columns ?? csv.rows[0].length
    const fileId=await session.submit({commandType:'createCSV',params:{fileName:csv.filename,columns}})
    if (!fileId) throw new CommandError('CSVFileNotFoundError')
    const write=async (row:readonly string[])=>{
      await session.submit({commandType:'csvWriteRow',params:{fileId,rowData:row}})
    }
    if (csv.rows.length) await write(csv.rows[0])
    const handle=new Proxy(csv,{
      get(target,key){
        if(key==='write_row') return async ({row}:{row:readonly string[]})=>{
          if (!Array.isArray(row) || row.length!==columns || row.some(c=>typeof c!=='string'))
            throw new CommandError('InvalidCSVRow')
          const copy=row.slice()
          await write(copy)
          await target.write_row({row:copy})
        }
        return Reflect.get(target,key)
      }
    })
    this.files.set(csv.filename,handle)
    return handle
  }
  async define_liquid(options: LiquidOptions) {
    this.ensureOpen()
    return new Liquid(options)
  }
  async create_and_start_step_group(options: {name:string; description?:string|null}) {
    return this.startGroup(options)
  }
  private startGroup({name, description = null}: {name: string; description?: string | null}) {
    this.ensureOpen()
    if (!name?.trim()) throw new CommandError('InvalidGroupName')
    const handle = new GroupedSteps(name, description, () => {
      if (this.groups.at(-1) !== handle) throw new CommandError('GroupOrder')
      this.groups.pop()
    })
    this.groups.push(handle)
    return handle
  }
  async group_steps(options: {name: string; description?: string | null}) {
    const context = this
    const sequence = (function* () {
      const group = context.startGroup(options)
      try { yield null }
      finally {
        // A synchronous iterator cannot await end_group(). Remove the scope
        // even if an explicit inner group was accidentally left open.
        if (context.groups.at(-1) !== group) {
          const index = context.groups.indexOf(group)
          if (index >= 0) context.groups.splice(index, 1)
          throw new CommandError('GroupOrder')
        }
        group.closeNow()
      }
    })()
    return sequence
  }
  get location_cache() {
    const engine = this.flex.engine
    return this.cacheRevision === engine.locationRevision && this.cacheLayoutRevision === engine.revision
      && !this.session?.done ? this.cache : null
  }
  set location_cache(value: Location | null) {
    this.ensureOpen()
    if (value !== null && !(value instanceof Location)) throw new CommandError('InvalidLocation')
    const engine = this.flex.engine
    if (value?.labware instanceof Well) {
      const well = value.labware
      if (!well.valid || engine.devices.spatial.labware(well.parent.mount) !== well.parent.physical ||
          well.parent.wells()[well.index] !== well || (this.session && this.labwares.get(well.parent.id) !== well.parent))
        throw new CommandError('InvalidLocation')
    }
    this.cache = value
    this.cacheRevision = engine.locationRevision
    this.cacheLayoutRevision = engine.revision
  }
  async load_trash_bin({location}: {location: string | number}) {
    this.ensureOpen()
    const slot = slotName(location), device = this.flex.engine.devices.at(slot)
    if (device?.part !== 'trash') throw new CommandError('NoTrashDefinedError')
    this.session?.bind(device, slot)
    let bin = this.bins.get(slot)
    if (!bin?.valid) this.bins.set(slot, bin = new TrashBin(device))
    return bin
  }
  async load_waste_chute() {
    this.ensureOpen()
    const present = () => /chute/i.test(this.flex.assembly.D3?.part ?? '')
    const device = this.flex.engine.devices.at('D3')
    if (!device || !present()) throw new CommandError('NoWasteChuteDefinedError')
    this.session?.bind(device, 'D3')
    if (!this.chute?.valid) this.chute = new WasteChute(device, present)
    return this.chute
  }
  get fixed_trash(): never { throw new CommandError('UnsupportedAPIError') }
  get max_speeds(): never { throw new CommandError('UnsupportedAPIError') }
  get rail_lights_on() {
    return this.flex.engine.railLights
  }
  get door_closed() {
    return this.flex.engine.motion.door === 0
  }
  is_simulating() {
    return true
  }
  async set_rail_lights(options: {on: boolean} | boolean) {
    const on = typeof options === 'boolean' ? options : options.on
    await this.dispatch({ commandType: 'setRailLights', params:{on} })
  }
  async delay({ seconds = 0, minutes = 0, msg }: { seconds?: number; minutes?: number; msg?: string | null } = {}) {
    if (!Number.isFinite(seconds) || !Number.isFinite(minutes) || seconds < 0 || minutes < 0)
      throw new CommandError('InvalidDuration')
    await this.dispatch({
      commandType: 'waitForDuration',
      params: {seconds:seconds + minutes * 60, ...(msg == null ? {} : {message:msg})},
    })
  }
  async create_timer({ seconds }: { seconds: number }) {
    const id = await this.dispatch({ commandType: 'createTimer', params:{time:seconds} })
    const timer = id && this.flex.engine.clock.task(id)
    if (!timer) throw new CommandError('ExpiredTimer')
    return new Task(timer)
  }
  async wait_for_tasks(options: {tasks: readonly Task[]} | readonly Task[]) {
    const tasks = 'tasks' in options ? options.tasks : options
    if (
      !Array.isArray(tasks) ||
      tasks.some((t) => !(t instanceof Task) || !ownsTask(t, this.flex.engine.clock))
    )
      throw new CommandError('InvalidTasks')
    await this.dispatch({ commandType: 'waitForTasks', params:{task_ids:tasks.map((t) => t.id)} })
  }
  async comment(options: {msg: string} | string) {
    const message = typeof options === 'string' ? options : options.msg
    await this.dispatch({ commandType: 'comment', params:{message} })
  }
  async pause(options: {msg?: string | null} | string = {}) {
    const message = typeof options === 'string' ? options : options.msg ?? ''
    if (!this.session) throw new CommandError('RunRequired')
    await this.dispatch({ commandType: 'waitForResume', params:{message} })
  }
  async resume() {
    if (!this.session) throw new CommandError('RunRequired')
    this.session.resume()
  }
  get loaded_labwares() {
    if (this.session?.done) return {}
    return Object.fromEntries([...this.labwares.values()].filter(w => w.valid).map(w => {
      const parent = w.parent
      return [typeof parent === 'string' ? parent : w.mount, w]
    }))
  }
  // Merely looking at a mounted component must not declare it loaded. Bind
  // only after the caller has validated the entire requested stack.
  private viewLabware(ware: Labware): Labware {
    const session = this.session
    if (!session) return ware
    const physical = ware.physical
    let view = this.labwareViews.get(physical)
    if (!view) {
      view = new Labware(this.flex.engine.devices.spatial, physical.device, {
        physical,
        active: () => !session.done,
        view: item => this.viewLabware(item),
        module: item => [...this.modules.values()].find(m => m.valid && m.id === item.id) ?? item,
        bind: item => this.bindLabware(item),
      })
      this.labwareViews.set(physical, view)
    }
    return view
  }
  private bindLabware(ware: Labware) {
    this.ensureOpen()
    const view = this.viewLabware(ware)
    this.session?.bind(view.device, view.mount)
    this.labwares.set(view.id, view)
    return view
  }
  load_labware(load_name: string, location: string): Labware
  load_labware(options: WareOptions): Promise<Labware>
  load_labware(input: WareOptions | string, location?: string) {
    if (typeof input !== 'string') return this.load_labware_by_name(input)
    return this.resolveWare({load_name:input, location:location!})
  }
  private resolveWare(options: WareOptions, adapterOnly = false) {
    this.ensureOpen()
    const {load_name, label, namespace, version, adapter, lid} = options
    let ware = this.flex.engine.devices.spatial.labware(labwareSlot(this.flex.assembly, address(options.location)))
    const holder = ware
    if (adapter || options.adapter_namespace != null || options.adapter_version != null) {
      if (!ware?.is_adapter || ware.load_name !== adapter ||
        (options.adapter_namespace != null && options.adapter_namespace !== ware.namespace) ||
        (options.adapter_version != null && options.adapter_version !== ware.version))
        throw new CommandError('AdapterNotLoadedError')
      ware = ware.child ?? undefined
    }
    if (!ware || (ware.device.part !== load_name && ware.load_name !== load_name) ||
        (version != null && version !== ware.version) || (namespace != null && namespace !== ware.namespace) ||
        (adapterOnly && !ware.is_adapter)) throw new CommandError('LabwareNotLoadedError')
    if (lid || options.lid_namespace != null || options.lid_version != null) {
      if (!ware.child || ware.child.load_name !== lid ||
        (options.lid_namespace != null && options.lid_namespace !== ware.child.namespace) ||
        (options.lid_version != null && options.lid_version !== ware.child.version)) throw new CommandError('LidNotLoadedError')
    }
    if (label != null && typeof label !== 'string') throw new CommandError('TypeError')
    if (adapter && holder) this.bindLabware(holder)
    const bound = this.bindLabware(ware)
    if (lid && ware.child) this.bindLabware(ware.child)
    return label == null ? bound : bound.bindLabel(label)
  }
  private installed(location: DeckLocation | object) {
    this.ensureOpen()
    return this.flex.engine.devices.spatial.labware(labwareSlot(this.flex.assembly, address(location)))
  }
  async load_labware_from_definition({labware_def,location,label}: {
    labware_def:DefinitionInput; location:DeckLocation | object; label?:string|null
  }) {
    const ware = matchDefinition(this.installed(location),labware_def)
    return this.resolveWare({load_name:ware.load_name,location,label})
  }
  async load_adapter_from_definition({adapter_def,location}: {
    adapter_def:DefinitionInput; location:DeckLocation | object
  }) {
    return this.bindLabware(matchDefinition(this.installed(location),adapter_def,true))
  }
  async load_lid_stack(options:StackRequest & {location:DeckLocation | Labware; adapter?:string|null
    adapter_version?:number|null; adapter_namespace?:string|null}) {
    this.ensureOpen()
    const {location,adapter,adapter_namespace,adapter_version} = options
    if (location instanceof Labware && (!location.valid || this.labwares.get(location.id) !== location)) {
      const parent = location.valid && location.parent
      if (this.session || !(parent instanceof Labware) || this.labwares.get(parent.id) !== parent ||
          parent.child !== location) throw new CommandError('LabwareNotLoadedError')
    }
    const first = location instanceof Labware ? location.child : this.installed(location)
    if (adapter != null || adapter_version != null || adapter_namespace != null) {
      if (!first?.is_adapter || first.load_name !== adapter ||
          (adapter_version != null && first.version !== adapter_version) ||
          (adapter_namespace != null && first.namespace !== adapter_namespace))
        throw new CommandError('AdapterNotLoadedError')
    }
    const layers = matchLids(adapter ? first?.child : first,options)
    if (location instanceof Labware) this.bindLabware(location)
    if (adapter && first) this.bindLabware(first)
    return layers.map(layer => this.bindLabware(layer))[0]
  }
  async load_labware_by_name(options: WareOptions) { return this.resolveWare(options) }
  async load_adapter(options: WareOptions) { return this.resolveWare(options, true) }
  async move_labware(options: MoveOptions): Promise<void>
  async move_labware(labware: Labware, new_location: string, flags?: {use_gripper?: boolean}): Promise<void>
  async move_labware(input: Labware | MoveOptions, destination?: string, flags = {use_gripper: true}) {
    const options: MoveOptions = input instanceof Labware
      ? {labware:input, new_location:destination!, use_gripper:flags.use_gripper ?? true} : input
    const {labware, new_location, use_gripper, pick_up_offset, drop_offset} = options
    if (!use_gripper) throw new CommandError('ManualTransferUnsupported')
    if (pick_up_offset || drop_offset) throw new CommandError('UnsupportedOffset')
    if (!labware?.valid || this.labwares.get(labware.id) !== labware)
      throw new CommandError('LabwareNotLoadedError')
    let target: string
    if (new_location instanceof ModuleContext) {
      if (this.loaded_modules[new_location.moduleSlot] !== new_location) throw new CommandError('ModuleNotLoadedError')
      target = new_location.mount + '+'
    } else if (new_location instanceof Labware) {
      if (!new_location.valid || this.labwares.get(new_location.id) !== new_location) throw new CommandError('LabwareNotLoadedError')
      target = new_location.mount + '+'
    } else target = labwareSlot(this.flex.assembly, address(new_location))
    await this.dispatch({ commandType: 'moveLabware', id: labware.id, destination: target })
  }
  async home() {
    await this.dispatch({ commandType: 'home', params:{} })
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
  load_module(options: ModuleOptions & {module_name: 'thermocyclerModuleV2'}): Promise<ThermocyclerContext>
  load_module(options: ModuleOptions & {module_name: 'heaterShakerModuleV1'}): Promise<HeaterShakerContext>
  load_module(options: ModuleOptions & {module_name: 'absorbanceReaderV1'}): Promise<AbsorbanceReaderContext>
  load_module(options: ModuleOptions & {module_name: 'temperatureModuleV2'}): Promise<TemperatureModuleContext>
  load_module(options: ModuleOptions & {module_name: 'magneticBlockV1'}): Promise<MagneticBlockContext>
  load_module(options: ModuleOptions & {module_name: 'flexStackerModuleV1'}): Promise<FlexStackerContext>
  load_module(options: ModuleOptions & {module_name: 'vacuumModuleV1'}): Promise<VacuumModuleContext>
  load_module(options: ModuleOptions): Promise<ModuleContext>
  load_module(input: ModuleOptions | string, slot?: string) {
    return typeof input === 'string' ? this.bindModule(input, slot) : this.loadModuleOptions(input)
  }
  private async loadModuleOptions({ module_name, location, configuration }: ModuleOptions) {
    if (configuration != null) throw new CommandError('UnsupportedConfiguration')
    return this.bindModule(module_name, location == null ? undefined : slotName(location))
  }
  private bindModule(model: string, slot?: string) {
    this.ensureOpen()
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
  load_instrument(model: string, mount: 'left' | 'right'): InstrumentContext
  load_instrument(options: InstrumentOptions): Promise<InstrumentContext>
  load_instrument(input: string | InstrumentOptions, mount?: 'left' | 'right') {
    return typeof input === 'string' ? this.bindInstrument(input, mount!) : this.loadInstrumentOptions(input)
  }
  private async loadInstrumentOptions(options: InstrumentOptions) {
    const {instrument_name, tip_racks, replace, liquid_presence_detection} = options
    if (replace) throw new CommandError('HardwareReplacementRequiresPreparation')
    const {left, right} = this.flex.pipettes
    const mount = options.mount ?? (left?.model === instrument_name && right?.model !== instrument_name ? 'left'
      : right?.model === instrument_name && left?.model !== instrument_name ? 'right' : null)
    if (mount !== 'left' && mount !== 'right') throw new CommandError('InvalidMount')
    if (tip_racks) validateRacks(this.flex.engine.devices, tip_racks)
    if (liquid_presence_detection != null && typeof liquid_presence_detection !== 'boolean')
      throw new CommandError('TypeError')
    const binding = this.bindInstrument(instrument_name, mount)
    if (tip_racks) binding.tip_racks = tip_racks
    if (liquid_presence_detection != null) binding.liquid_presence_detection = liquid_presence_detection
    return binding
  }
  private bindInstrument(model: string, mount: 'left' | 'right') {
    this.ensureOpen()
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
