import { Device, type Devices } from '../runtime/devices.ts'
import { CommandError, type Engine, type Command } from '../engine/engine.ts'
import { Labware, Well, Location } from '../runtime/spatial.ts'
import { TrashBin, WasteChute } from './accessories.ts'
import { API_VERSION, boolean, positive } from './values.ts'
import { Clearances } from './properties.ts'
type VolumeOptions = {
  volume?:number | null; location?:Well | Location | null; rate?:number; flow_rate?:number | null
  end_location?:Location | null; movement_delay?:number | null
}
type DispenseOptions = Omit<VolumeOptions,'location'> & {
  location?:Well | Location | TrashBin | WasteChute | null; push_out?:number | null
}

export const NozzleLayout = Object.freeze({
  ALL:'ALL', SINGLE:'SINGLE', PARTIAL_COLUMN:'PARTIAL_COLUMN', COLUMN:'COLUMN', ROW:'ROW', QUADRANT:'QUADRANT',
} as const)
export function validateRacks(tree: Devices, racks: readonly Labware[]) {
  if (!Array.isArray(racks) || new Set(racks).size !== racks.length || racks.some(r => !(r instanceof Labware)
    || !r.valid || !r.is_tiprack || tree.spatial.labware(r.mount) !== r.physical))
    throw new CommandError('InvalidTipRack')
}
type Layout = {
  style: typeof NozzleLayout[keyof typeof NozzleLayout]; start?: string | null; end?: string | null
  front_right?: string | null; back_left?: string | null; tip_racks?: readonly Labware[] | null
}
type Pick = TipSelection & { location?: Location | Well | Labware | null; presses?: number | null
  increment?: number | null; prep_after?: boolean | null }
type Drop = TipSelection & { location?: Location | Well | TrashBin | WasteChute | null
  home_after?: boolean | null; alternate_drop_location?: boolean | null }
type Move = TipSelection & { location: Location | TrashBin | WasteChute | Well; force_direct?: boolean
  minimum_z_height?: number | null; speed?: number | null; publish?: boolean }
type TipSelection = { nozzle?: string; layout?: string }
export class InstrumentPreferences {
  racks: readonly Labware[] = Object.freeze([])
  first: Well | null = null
  detection = false
  // protocol_api/core/engine/protocol.py sets this on loading. The visual
  // planner still applies the lower limits of each individual slide.
  movementSpeed = 400
  readonly clearances = new Clearances(1,1)
  layout?: string
  disposal?: Labware | TrashBin | WasteChute
}
export class InstrumentContext extends Device {
  protected readonly engine: Engine
  constructor(engine: Engine, tree: Devices, id: string, part: string) {
    super(tree, id, part)
    this.engine = engine
  }
  private readonly preferences = new InstrumentPreferences()
  private ensureAttached() {
    if (!this.valid) throw new CommandError('InstrumentNotLoadedError')
  }
  get api_version() { return API_VERSION }
  get default_speed() { return this.preferences.movementSpeed }
  set default_speed(value:number) { this.ensureAttached(); this.preferences.movementSpeed = positive(value) }
  async reset_tipracks() {
    const racks = this.tip_racks
    this.ensureAttached()
    if (this.engine.blocked) throw new CommandError('DeviceBusy')
    const spatial = this.tree.spatial
    validateRacks(this.tree,racks)
    if (racks.some(r => r.device.part === 'rack' || r.device.part === 'covered'))
      throw new CommandError('LabwareIsNotTipRackError')
    for (const d of this.tree.all)
      if (spatial.heldTips(d).some(m => racks.some(r => r.physical === m.tip.origin.parent)))
        throw new CommandError('TipsStillAttached')
    for (const rack of racks) spatial.updateRack(rack.physical,true)
    this.starting_tip = null
  }
  get type() { return this.channels === 1 ? 'single' : 'multi' }
  get max_volume() {
    const value = this.definition?.nominalCapacityUl
    if (value === undefined) throw new CommandError('MissingDefinition')
    return value
  }
  get hw_pipette() {
    this.ensureAttached()
    return Object.freeze({name:this.name, model:this.model, channels:this.channels, pipette_id:this.id, max_volume:this.max_volume})
  }
  get liquid_presence_detection() { return this.preferences.detection }
  set liquid_presence_detection(value: boolean) { this.ensureAttached(); this.preferences.detection = boolean(value) }
  get tip_racks() { return Object.freeze(this.preferences.racks.filter(r => r.valid)) }
  set tip_racks(value: readonly Labware[]) {
    this.ensureAttached()
    validateRacks(this.tree, value)
    this.preferences.racks = Object.freeze([...value])
    if (this.preferences.first && !value.includes(this.preferences.first.parent)) this.preferences.first = null
  }
  get starting_tip() { return this.preferences.first?.valid ? this.preferences.first : null }
  set starting_tip(value: Well | null) {
    this.ensureAttached()
    if (value !== null && (!(value instanceof Well) || !value.valid || !this.tip_racks.includes(value.parent)))
      throw new CommandError('InvalidStartingTip')
    this.preferences.first = value
  }
  get trash_container() {
    if (!this.preferences.disposal?.valid) throw new CommandError('NoTrashDefinedError')
    return this.preferences.disposal
  }
  set trash_container(value: Labware | TrashBin | WasteChute) {
    this.ensureAttached()
    if (value instanceof Labware ? !value.valid || this.tree.spatial.labware(value.mount) !== value.physical :
      !(value instanceof TrashBin || value instanceof WasteChute) || !value.belongsTo(this.tree))
      throw new CommandError('InvalidTrashContainer')
    this.preferences.disposal = value
  }
  async configure_nozzle_layout({style, start, end, front_right, back_left, tip_racks}: Layout) {
    if (this.has_tip) throw new CommandError('TipAttached')
    const names = this.definition?.nozzleLayouts
    const selected = style === 'ALL' ? undefined :
      style === 'SINGLE' ? 'Single' + start :
      style === 'ROW' ? 'Row' + start?.[0] :
      style === 'COLUMN' ? 'Column' + start?.slice(1) :
      style === 'PARTIAL_COLUMN' ? start + 'to' + end : ''
    if (front_right != null || back_left != null || (end != null && style !== 'PARTIAL_COLUMN') ||
        (style === 'ALL' && start != null) || (selected != null &&
          (!start || !names || !Object.hasOwn(names, selected) || !names[selected].includes(start))))
      throw new CommandError('UnknownNozzleLayout')
    this.tip_racks = tip_racks ?? []
    this.preferences.layout = selected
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
  async home() {
    this.ensureAttached()
    await this.run('home')
    return this
  }
  // Deprecated by the upstream API. Only the no-argument call remains valid.
  async delay({args, kwargs}: {args?:readonly unknown[];kwargs?:Readonly<Record<string,unknown>>} = {}) {
    this.ensureAttached()
    if (args?.length || (kwargs && Object.keys(kwargs).length)) throw new CommandError('UnsupportedAPIError')
  }
  get current_volume() {
    const matches = this.held()
    const tool = this.tree.byId(this.id)!
    const entry = this.engine.annotations.contents(tool, matches[0]?.tip.id)
    return entry ? entry.contents.volume + entry.air : 0
  }
  get well_bottom_clearance() { return this.preferences.clearances }
  private virtualWell(value: DispenseOptions['location']) {
    if (!(value instanceof Well)) throw new CommandError('ExplicitVirtualWellRequired')
    this.location(value, 'A1')
    return value
  }
  private async changeLabel(commandType: 'aspirate' | 'dispense', options: DispenseOptions) {
    const {volume, rate, flow_rate, end_location, movement_delay, push_out} = options
    if ((rate != null && rate !== 1) || flow_rate != null || end_location != null || movement_delay != null || push_out != null)
      throw new CommandError('UnsupportedVirtualOption')
    const well = this.virtualWell(options.location)
    await this.run(commandType, {value:volume ?? undefined, slot:well.parent.mount, well:well.well_name})
    return this
  }
  async aspirate(options: VolumeOptions = {}) { return this.changeLabel('aspirate', options) }
  async dispense(options: DispenseOptions = {}) { return this.changeLabel('dispense', options) }
  async air_gap(options: {volume?:number|null; height?:number|null; in_place?:boolean|null; rate?:number|null; flow_rate?:number|null} = {}) {
    if (options.height != null || options.in_place === false || options.rate != null || options.flow_rate != null)
      throw new CommandError('UnsupportedVirtualOption')
    await this.run('airGapInPlace', {value:options.volume ?? undefined})
    return this
  }
  async blow_out(options: {location?:DispenseOptions['location']; flow_rate?:number|null} = {}) {
    if (options.flow_rate != null) throw new CommandError('UnsupportedVirtualOption')
    const well = options.location == null ? null : this.virtualWell(options.location)
    if (well) await this.run('blowout', {slot:well.parent.mount, well:well.well_name})
    else await this.run('blowOutInPlace')
    return this
  }
  async prepare_to_aspirate() { await this.run('prepareToAspirate') }
  async detect_liquid_presence({well}: {well:Well}) {
    // This virtual flag is meaningful only for explicitly annotated wells.
    return this.virtualWell(well).current_liquid_volume() > 0
  }
  async require_liquid_presence(options: {well:Well}) {
    if (!await this.detect_liquid_presence(options)) throw new CommandError('NoVirtualLiquid')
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
      this.tree.spatial.labware(well.parent.mount) !== well.parent.physical ||
      well.parent.wells_by_name()[well.well_name] !== well
    )
      throw new CommandError('InvalidWell')
    return { slot: well.parent.mount, well: well.well_name, nozzle }
  }
  // A named mesh layout describes one atomic group. In the absence of a
  // selection, all registered nozzles on the mounted model participate.
  async pick_up_tip(input: Pick | Well = {}, options: TipSelection = {}) {
    const args: Pick = input instanceof Well ? {location: input, ...options} : input
    const {nozzle, layout = this.preferences.layout} = args
    if (args.presses != null || args.increment != null || args.prep_after != null)
      throw new CommandError('UnsupportedTipOption')
    let location = args.location
    if (location == null || location instanceof Labware) {
      const racks = location ? [location] : this.tip_racks
      validateRacks(this.tree, racks)
      const start = this.starting_tip
      for (const rack of racks.slice(start ? Math.max(0, racks.indexOf(start.parent)) : 0)) {
        location = rack.next_tip({num_tips:this.active_channels, starting_tip:start})
        if (location) break
      }
      if (!(location instanceof Well)) throw new CommandError('OutOfTipsError')
    }
    if (!(location instanceof Well)) throw new CommandError('InvalidWell')
    const layouts = this.definition?.nozzleLayouts
    if (layout !== undefined && (typeof layout !== 'string' || !layouts || !Object.hasOwn(layouts, layout)))
      throw new CommandError('UnknownNozzleLayout')
    const anchor = nozzle ?? (layout?.startsWith('H1to') ? 'H1' : layout ? layouts?.[layout][0] : 'A1')
    await this.run('pickUpTip', { ...this.location(location, anchor ?? 'A1'), layout })
    return this
  }
  async drop_tip(input: Drop | Well = {}, options: TipSelection = {}) {
    const args: Drop = input instanceof Well ? {location: input, ...options} : input
    const {nozzle, layout = this.preferences.layout} = args
    if (args.home_after || args.alternate_drop_location) throw new CommandError('UnsupportedTipOption')
    const location = args.location ?? this.trash_container
    if (location instanceof TrashBin || location instanceof WasteChute) {
      if (!location.belongsTo(this.tree) || Object.values(location.offset).some(v => v !== 0))
        throw new CommandError('UnsupportedTipDestination')
      await this.run('dropTip', {destination:location.location})
      return this
    }
    if (!(location instanceof Well) || !location.valid) throw new CommandError('UnsupportedTipDestination')
    const anchor = nozzle ?? this.held().find((m) => m.tip.origin === location.physical)?.nozzle
    if (!anchor || !location || this.tip(anchor)?.origin !== location.physical)
      throw new CommandError('UnsupportedTipDestination')
    await this.run('dropTip', { ...this.location(location, anchor), layout })
    return this
  }
  async return_tip({ nozzle, layout, home_after }: TipSelection & {home_after?: boolean | null} = {}) {
    if (home_after) throw new CommandError('UnsupportedTipOption')
    const anchor = nozzle ?? this.held()[0]?.nozzle
    if (!anchor) throw new CommandError('TipNotAttached')
    const location = this.tip(anchor)?.origin
    if (!location) throw new CommandError('TipNotAttached')
    return this.drop_tip(location, { nozzle: anchor, layout })
  }
  // Preview horizontal alignment only, at the retracted height.
  async move_to(input: Move | Well, options: TipSelection = {}) {
    const args = input instanceof Well ? {location:input, ...options} : input
    const {nozzle = 'A1'} = args
    if ('force_direct' in args && args.force_direct || 'minimum_z_height' in args && args.minimum_z_height != null) throw new CommandError('UnsupportedMotionOption')
    const location = args.location instanceof Location ? args.location.labware : args.location
    if (!(location instanceof Well)) throw new CommandError('InvalidWell')
    if (args.location instanceof Location) {
      const point = location.top().point
      if (args.location._meniscus_tracking || point.x !== args.location.point.x ||
          point.y !== args.location.point.y || point.z !== args.location.point.z)
        throw new CommandError('UnsupportedOffset')
    }
    await this.run('moveToWell', {...this.location(location, nozzle), speed:'speed' in args ? args.speed ?? this.default_speed : this.default_speed})
    return this
  }
  get active_channels() {
    return this.held().length || (this.preferences.layout && this.definition?.nozzleLayouts?.[this.preferences.layout]?.length) || this.channels
  }
  protected async run(commandType: string, fields: Partial<Command> = {}) {
    if (!this.valid) throw new CommandError('InstrumentNotLoadedError')
    return this.engine.execute({ ...fields, commandType, id: commandType === 'home' ? undefined : this.id })
  }
}
