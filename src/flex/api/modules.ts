import {parseRequest} from '../commands/request.ts'
import {requestSupport} from '../commands/translate.ts'
import { matchDefinition, type DefinitionInput } from '../runtime/spatial.ts'
import type { Dependencies } from '../core/dependencies.ts'
import type { Indicator } from '../simulation/indicators.ts'
import { Device, type Devices } from '../runtime/devices.ts'
import type { Labware } from '../runtime/spatial.ts'
import { description } from '../runtime/locations.ts'
import { CommandError, type Command, type Engine } from '../engine/engine.ts'
import type { Task as ClockTask, SimulationClock } from '../engine/clock.ts'
import { API_VERSION } from './values.ts'

// Timestamps use a deterministic Unix epoch plus elapsed simulation time.
// Return new Date values so a caller cannot modify another reader's view.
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
    return new Date(taskOwners.get(this)!.start)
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
    return this.done ? new Date(taskOwners.get(this)!.end) : null
  }
}
export function ownsTask(task: Task, clock: SimulationClock) {
  const data = taskOwners.get(task)
  return !!data && data.status !== 'cancelled' && data === clock.task(data.id)
}

// Flex models in shared-data/python/opentrons_shared_data/module/types.py.
const moduleTypes = {
  magneticBlockV1: 'magneticBlockType',
  temperatureModuleV2: 'temperatureModuleType',
  thermocyclerModuleV2: 'thermocyclerModuleType',
  heaterShakerModuleV1: 'heaterShakerModuleType',
  absorbanceReaderV1: 'absorbanceReaderType',
  flexStackerModuleV1: 'flexStackerModuleType',
  vacuumModuleV1: 'vacuumModuleType',
} as const

type Binding = { name: string; namespace?: string | null; version?: number | null }
type LoadOptions = Binding & {
  label?: string | null
  adapter?: string | null
  adapter_namespace?: string | null
  adapter_version?: number | null
  lid?: string | null
  lid_namespace?: string | null
  lid_version?: number | null
}

function match(ware: Labware | null | undefined, { name, namespace, version }: Binding) {
  if (!ware || !ware.valid || (ware.load_name !== name && ware.device.part !== name) ||
      (namespace != null && namespace !== ware.namespace) || (version != null && version !== ware.version))
    throw new CommandError('LabwareNotLoadedError')
  return ware
}

// Convert the object's existing control vocabulary to the same requests as
// the screen and the analysis reader. Local-only visual tracks have no wire
// equivalent and remain private to the shared planner.
export function moduleControl(moduleId:string,commandType:string,fields:Partial<Command>={}) {
  if (commandType==='waitForTasks') return parseRequest({commandType,params:{task_ids:fields.taskIds}})
  if (commandType==='home') return parseRequest({commandType,params:{}})
  if (fields.frames || requestSupport(commandType)!=='virtual') return
  const params:Record<string,unknown>={moduleId}
  if ('value' in fields && !Number.isFinite(fields.value)) throw new CommandError('InvalidSetpoint')
  if (fields.value!==undefined) params[commandType.endsWith('ShakeSpeed')?'rpm':'celsius']=fields.value
  return parseRequest({commandType,params})
}

// Handles reference a committed instance. Neither slot nor USB number
// suffices as identity when a replacement takes the same place.
export class ModuleContext extends Device {
  protected readonly engine: Engine
  constructor(engine: Engine, tree: Devices, id: string, part: string) {
    super(tree, id, part)
    this.engine = engine
  }
  get api_version() {
    return API_VERSION
  }
  override get model() {
    const name = super.model
    if (!Object.hasOwn(moduleTypes, name)) throw new CommandError('UnknownModuleModel')
    return name as keyof typeof moduleTypes
  }
  get type() {
    return moduleTypes[this.model]
  }
  // The stacker's fixture is mounted in column 3. Its module address is
  // in column 4. An independent magnetic block can occupy column 3.
  get moduleSlot() {
    return this.part === 'stacker' ? this.mount[0] + '4' : this.mount
  }
  override get parent() {
    return this.moduleSlot
  }
  get serial_number() {
    return this.id
  }
  override get labware() {
    const slot = this.part === 'stacker' ? this.moduleSlot : this.mount + '+'
    return this.tree.spatial.labware(slot) ?? null
  }
  // A scoped protocol registers the already mounted instance here.
  protected bindLabware(ware: Labware) {
    return ware
  }
  async load_adapter_from_definition({definition}: {definition:DefinitionInput}) {
    return this.bindLabware(matchDefinition(this.labware,definition,true))
  }
  async load_labware_from_definition({definition,label}: {definition:DefinitionInput; label?:string|null}) {
    const ware = matchDefinition(this.labware,definition)
    return this.load_labware({name:ware.load_name,label})
  }
  async load_adapter(options: Binding) {
    if (!this.valid) throw new CommandError('ModuleNotLoadedError')
    const adapter = match(this.labware, options)
    if (!adapter.is_adapter) throw new CommandError('InvalidAdapter')
    return this.bindLabware(adapter)
  }
  async load_labware(options: LoadOptions) {
    if (!this.valid) throw new CommandError('ModuleNotLoadedError')
    const { adapter, lid, label } = options
    let current = this.labware
    if (adapter != null) {
      const holder = match(current, {
        name: adapter, namespace: options.adapter_namespace, version: options.adapter_version,
      })
      if (!holder.is_adapter) throw new CommandError('InvalidAdapter')
      current = holder.children[0] ?? null
    } else if (options.adapter_namespace != null || options.adapter_version != null)
      throw new CommandError('InvalidAdapter')
    const ware = match(current, options)
    if (lid != null) match(ware.children[0], {
      name: lid, namespace: options.lid_namespace, version: options.lid_version,
    })
    else if (options.lid_namespace != null || options.lid_version != null) throw new CommandError('InvalidLid')
    if (label != null && typeof label !== 'string') throw new CommandError('InvalidLabel')
    return this.bindLabware(ware).bindLabel(label)
  }
  async load_labware_by_name(options: Binding & { label?: string | null }) {
    return this.load_labware(options)
  }
  protected async run(commandType: string, fields: Partial<Command> = {}) {
    if (!this.valid) throw new CommandError('ModuleNotLoadedError')
    const request=moduleControl(this.id,commandType,fields)
    if(request) return this.engine.submit(request)
    return this.engine.execute({ ...fields, commandType, id:this.id })
  }
  protected async background(commandType: string, value: number) {
    const id = await this.run(commandType, { value })
    const timer = id && this.engine.clock.task(id)
    if (!timer) throw new CommandError('ExpiredTimer')
    return new Task(timer)
  }
  protected async startDisplay(commandType:string, frames:readonly Indicator[], repetitions:number) {
    const id = await this.run(commandType,{frames,repetitions})
    const data = id && this.engine.clock.task(id)
    if (!data) throw new CommandError('ExpiredTimer')
    return new Task(data)
  }
  protected temperatureView(channel: 'block' | 'lid', initial: number | null) {
    // Use the actual registry identity even when invoked on a run proxy.
    const device = this.tree.byId(this.id)
    if (!this.valid || !device) throw new CommandError('ModuleNotLoadedError')
    const display = channel === 'block' && this.engine.indicators.view(device)
    if (display && display.kind === 'block') return {
      status:display.changing ? 'changing' : 'holding at target', value:display.changing ? null : display.value,
    }
    const current = this.engine.transition(device, channel)
    const target = channel === 'lid' ? device.state.lidTarget : device.state.targetTemperature
    if (!current) return { status: target == null ? 'idle' : 'holding at target', value: target ?? initial }
    const origin = current.from ?? initial
    return {
      status: origin != null && origin > current.target ? 'cooling' : 'heating',
      value: current.value ?? initial,
    }
  }
}

export class TemperatureModuleContext extends ModuleContext {
  get status() {
    return this.temperatureView('block', 0).status
  }
  get temperature() {
    return this.temperatureView('block', 0).value ?? 0
  }
  get target() {
    return this.state.targetTemperature ?? null
  }
  async start_set_temperature({ celsius }: { celsius: number }) {
    return this.background('temperatureModule/setTargetTemperature', celsius)
  }
  async await_temperature(options?: { celsius: number }) {
    if (options && options.celsius !== this.target) throw new CommandError('TargetMismatch')
    await this.run('temperatureModule/waitForTemperature')
  }
  async set_temperature(options: { celsius: number }) {
    await this.start_set_temperature(options)
    await this.await_temperature(options)
  }
  async deactivate() {
    await this.run('temperatureModule/deactivate')
  }
}

type BlockOptions = { temperature: number; ramp_rate?: number | null; block_max_volume?: number | null }

type DisplayProfile = {steps:readonly Dependencies['ThermocyclerStep'][]; repetitions:number; block_max_volume?:number|null}
function time(seconds?: number|null, minutes?: number|null) {
  const values = [seconds ?? 0,minutes ?? 0]
  if (values.some(n => !Number.isFinite(n) || n < 0)) throw new CommandError('InvalidDuration')
  return (values[0]+60*values[1])*1000
}
export class ThermocyclerContext extends ModuleContext {
  private get profile() {
    const device = this.tree.byId(this.id)
    if (!this.valid || !device) throw new CommandError('ModuleNotLoadedError')
    return this.engine.indicators.view(device)
  }
  get current_cycle_index() { return this.profile?.cycle ?? null }
  get total_cycle_count() { return this.profile?.cycles ?? null }
  get current_step_index() { return this.profile?.step ?? null }
  get total_step_count() { return this.profile?.steps ?? null }
  get hold_time() { return this.profile?.hold ?? null }
  async start_execute_profile(options:DisplayProfile) {
    if (options.block_max_volume != null || options.steps.some(s => s.ramp_rate != null))
      throw new CommandError('UnsupportedThermalModel')
    return this.startDisplay('thermocycler/startRunExtendedProfile',options.steps.map(s => ({
      kind:'block', value:s.temperature, holdMs:time(s.hold_time_seconds,s.hold_time_minutes),
    })),options.repetitions)
  }
  async execute_profile(options:DisplayProfile) {
    const task = await this.start_execute_profile(options)
    await this.run('waitForTasks',{taskIds:[task.id]})
  }
  get block_target_temperature() {
    return this.state.targetTemperature ?? null
  }
  get block_temperature_status() {
    return this.temperatureView('block', null).status
  }
  get block_temperature() {
    return this.temperatureView('block', null).value
  }
  get lid_target_temperature() {
    return this.state.lidTarget ?? null
  }
  get lid_temperature_status() {
    return this.temperatureView('lid', null).status
  }
  get lid_temperature() {
    return this.temperatureView('lid', null).value
  }
  async start_set_block_temperature({ temperature, ramp_rate, block_max_volume }: BlockOptions) {
    if (ramp_rate != null || block_max_volume != null) throw new CommandError('UnsupportedThermalModel')
    return this.background('thermocycler/setTargetBlockTemperature', temperature)
  }
  async start_set_lid_temperature({ temperature }: { temperature: number }) {
    return this.background('thermocycler/setTargetLidTemperature', temperature)
  }
  async set_block_temperature(options: BlockOptions & {
    hold_time_seconds?: number | null
    hold_time_minutes?: number | null
  }) {
    if (options.hold_time_minutes != null || options.hold_time_seconds != null)
      return this.execute_profile({steps:[{temperature:options.temperature,ramp_rate:options.ramp_rate,
        hold_time_minutes:options.hold_time_minutes ?? 0,hold_time_seconds:options.hold_time_seconds ?? 0}],
        repetitions:1,block_max_volume:options.block_max_volume})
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
    if (this.engine.movingJoint?.id === this.id) return 'in_between'
    return this.state.lid_position ?? null
  }
  private async moveLid(command: string) {
    const result = await this.run(command)
    if (result !== 'open' && result !== 'closed') throw new CommandError('InvalidLidResult')
    return result
  }
  async open_lid() {
    return this.moveLid('thermocycler/openLid')
  }
  async close_lid() {
    return this.moveLid('thermocycler/closeLid')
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
    if (!this.valid) throw new CommandError('ModuleNotLoadedError')
    return this.engine.shakerStatus(this.id)
  }
  get temperature_status() {
    return this.temperatureView('block', 23).status
  }
  get current_temperature() {
    return this.temperatureView('block', 23).value ?? 23
  }
  get target_temperature() {
    return this.state.targetTemperature ?? null
  }
  async set_shake_speed({ rpm }: { rpm: number }) {
    return this.background('heaterShaker/setShakeSpeed', rpm)
  }
  async set_and_wait_for_shake_speed({ rpm }: { rpm: number }) {
    await this.run('heaterShaker/setAndWaitForShakeSpeed', { value: rpm })
  }
  async deactivate_shaker() {
    await this.run('heaterShaker/deactivateShaker')
  }
  async set_target_temperature({ celsius }: { celsius: number }) {
    return this.background('heaterShaker/setTargetTemperature', celsius)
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
    const moving = this.engine.movingJoint
    if (moving?.id === this.id) return moving.to ? 'opening' : 'closing'
    return 'idle_' + (this.state.labware_latch_status ?? 'unknown')
  }
  async open_labware_latch() {
    await this.run('heaterShaker/openLabwareLatch')
  }
  async close_labware_latch() {
    await this.run('heaterShaker/closeLabwareLatch')
  }
}

export class AbsorbanceReaderContext extends ModuleContext {
  is_lid_on() {
    return this.state.is_lid_on === true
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
  get_max_storable_labware_from_list({ labware, stacking_offset_z }: {
    labware: readonly Labware[]
    stacking_offset_z?: number | null
  }): readonly Labware[] {
    if (!this.valid) throw new CommandError('ModuleNotLoadedError')
    if (!Array.isArray(labware)) throw new CommandError('InvalidLabwareList')
    if (!labware.length) return Object.freeze([])
    const first = labware[0]
    const dimensions = this.definition?.dimensionsMm
    if (!dimensions || !('maxStackerFillHeight' in dimensions))
      throw new CommandError('MissingStackerDimensions')
    for (const item of labware) {
      if (!item?.valid || item.physical !== this.tree.spatial.labware(item.mount) || item.uri !== first.uri ||
          item.children.length || typeof item.parent === 'object' && 'is_adapter' in item.parent)
        throw new CommandError('UnsupportedStackerGroup')
    }
    const height = first.sizeMm?.[2]
    // Pinned state/labware.py:get_labware_overlap_offsets falls back to 0.
    const overlap = stacking_offset_z ?? description(first.device.part).stackingOffsetZ ?? 0
    if (!height || !Number.isFinite(overlap) || overlap >= height)
      throw new CommandError('InvalidStackingOffset')
    // state/modules.py:stacker_max_pool_count_by_height
    const count = Math.floor((dimensions.maxStackerFillHeight - overlap) / (height - overlap))
    return Object.freeze(labware.slice(0, Math.max(0, count)))
  }
  get_current_storable_labware_from_list({labware}:{labware:readonly Labware[]}) {
    return this.get_max_storable_labware_from_list({labware}).slice(this.get_stored_labware().length)
  }
  get_stored_labware(): readonly Labware[] {
    if (!this.valid) throw new CommandError('ModuleNotLoadedError')
    // flex-static/1 models the shuttle, not the internal magazine. An
    // unconfigured magazine contains no items, even with an occupied shuttle.
    return Object.freeze([])
  }
}

type PumpOptions = {duration_s?:number|null; ramp_rate?:number|null; timeout_s?:number|null
  vent_after?:boolean|null; equalize_timeout_s?:number|null}
export class VacuumModuleContext extends ModuleContext {
  private displayPump(kind:'pressure'|'power', value:number, options:PumpOptions) {
    if (options.timeout_s != null || options.equalize_timeout_s != null || options.ramp_rate != null ||
      options.duration_s == null) throw new CommandError('UnsupportedDisplayTiming')
    return this.startDisplay(kind === 'power' ? 'vacuumModule/startSetVacuumPower' : 'vacuumModule/startSetVacuumPressure',
      [{kind,value,holdMs:time(options.duration_s),vent:options.vent_after ?? false}],1)
  }
  async start_set_vacuum_power(options:PumpOptions & {percent_power:number}) {
    return this.displayPump('power',options.percent_power,options)
  }
  async start_set_vacuum_pressure(options:PumpOptions & {gauge_pressure_mbar:number}) {
    return this.displayPump('pressure',options.gauge_pressure_mbar,options)
  }
  async start_execute_profile(options:{steps:readonly Dependencies['VacuumModuleStep'][]; repetitions?:number
    vent_after?:boolean; equalize_timeout_s?:number|null}) {
    if (options.equalize_timeout_s != null) throw new CommandError('UnsupportedDisplayTiming')
    const frames = options.steps.map((s): Indicator => {
      if (s.ramp_rate != null || s.timeout_seconds != null || s.vent_after != null ||
        (s.enable_pump !== false && (s.percent_power == null) === (s.gauge_pressure_mbar == null)))
        throw new CommandError('UnsupportedDisplayTiming')
      return {kind:s.enable_pump === false ? 'off' : s.percent_power != null ? 'power' : 'pressure',
        value:s.percent_power ?? s.gauge_pressure_mbar ?? 0, holdMs:time(s.hold_time_seconds,s.hold_time_minutes),
        vent:options.vent_after}
    })
    return this.startDisplay('vacuumModule/startRunProfile',frames,options.repetitions ?? 1)
  }
  async stop_vacuum_pump() { await this.run('vacuumModule/stopVacuum') }
  get manifold_dock() {
    return Object.freeze({ addressable_area_name: this.model + 'Dock' + this.mount[0] + '4' })
  }
  // API metadata only, not measured values. Source: module_contexts.py:1884–1915.
  get max_gauge_pressure_mbar() { return -800 }
  get min_gauge_pressure_mbar() { return 0 }
  get vent_open() {
    return this.state.ventOpen
  }
  async open_vent(options?: { equalize_timeout_s?: number | null }) {
    if (options?.equalize_timeout_s != null) throw new CommandError('UnsupportedPressureModel')
    await this.run('vacuumModule/openVent')
  }
  async close_vent() {
    await this.run('vacuumModule/closeVent')
  }
}
