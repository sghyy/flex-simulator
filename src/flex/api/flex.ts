import { Device, Devices, definitionFor, robotGeometry } from '../runtime/devices.ts'
import { change, type Assembly, type Change } from '../runtime/assembly.ts'
import { CommandError, Engine, type Projection } from '../engine/engine.ts'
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
  | { ready: true; changed: boolean; context: ProtocolContext }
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
  protected async run(commandType: string) {
    if (!this.valid) throw new CommandError('ModuleNotLoadedError')
    return this.engine.execute({ commandType, id: this.id })
  }
}
export class ThermocyclerContext extends ModuleContext {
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

const contexts: Record<string, typeof ModuleContext> = {
  cycler: ThermocyclerContext,
  shaker: HeaterShakerContext,
  reader: AbsorbanceReaderContext,
}
export class RobotContext {
  private readonly engine: Engine
  constructor(engine: Engine) {
    this.engine = engine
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
    return this.engine.execute({ commandType: 'home' })
  }
  maintenance(position: 'front' | 'front96' | 'lower96') {
    return this.engine.execute({ commandType: 'calibration/moveToMaintenancePosition', position })
  }
  open_door() {
    return this.engine.execute({ commandType: 'simulator/openDoor' })
  }
  close_door() {
    return this.engine.execute({ commandType: 'simulator/closeDoor' })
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
    await this.engine.execute({ commandType, id: grip.id })
  }
}

export class Flex {
  readonly engine: Engine
  readonly robot: RobotContext
  private commitLayout?: LayoutCommit
  private preparing = false
  constructor(assembly: Assembly = {}, projection?: Projection) {
    const tree = new Devices((registry, id, part) => {
      const context = contexts[part]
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
        this.engine.reconcile(next)
        return true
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
    const { initial, next, ready, changes } = planHardware(expected, target)
    if (!ready) {
      if (strategy === 'verify') return { strategy, changes, ready: false, changed: false }
      this.engine.validateAssembly(next)
      this.preparing = true
      try {
        if (!this.commitLayout || !(await this.commitLayout(initial, next)) || this.assembly !== next)
          throw new CommandError('LayoutNotApplied')
      } finally {
        this.preparing = false
      }
    }
    return { strategy, changes, ready: true, changed: !ready, context: this.createProtocolContext() }
  }
  // Both the UI transaction and headless callers use this same reducer.
  prepare(command: Change | { kind: 'usb'; slot: string; port: number }) {
    if (this.engine.busy) throw new CommandError('DeviceBusy')
    const next = change(this.assembly, command)
    this.engine.validateAssembly(next)
    return next
  }
}

export class ProtocolContext {
  readonly api_version = '2.31'
  private readonly flex: Flex
  private readonly modules = new Map<string, ModuleContext>()
  private readonly instruments = new Map<string, Device>()
  constructor(flex: Flex) {
    this.flex = flex
  }
  get robot() {
    return this.flex.robot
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
    this.modules.set(item.moduleSlot, item)
    return item
  }
  load_instrument(model: string, mount: 'left' | 'right') {
    const tool = this.flex.pipettes[mount]
    if (!tool || tool.model !== model) throw new CommandError('InstrumentNotLoadedError')
    this.instruments.set(mount, tool)
    return tool
  }
}
