import { API_VERSION, finite, Liquid } from '../api/values.ts'
import { CommandError } from '../engine/errors.ts'
import { Point, Location, select, description, grouped, type Selection, type MeniscusTarget } from './locations.ts'
export { Point, Location } from './locations.ts'
import source from '../data/spatial.json' with { type: 'json' }
import { tipLengthMm, tipMouthMm } from '../data/tipFit.ts'
import hardware from '../data/hardware.ts'
import { change, heads, localMm, parentOf, tips, type Assembly } from './assembly.ts'
import type { Device, Devices } from './devices.ts'
import type { RigPose } from '../motion/gantry.ts'

// All vectors are immutable and expressed in Flex-local, Z-up millimetres.
// Only the scene layer converts them to the rendering frame.
export type PointMm = readonly [number, number, number]
type Grip = Readonly<{ centerMm: PointMm; widthMm: number; source: 'model' | 'definition' }>
type Descriptor = {
  model: string
  version: number
  size: PointMm
  grip?: Grip
  wells: readonly [string, number, number, number, number][]
}
const definitions = source.definitions as unknown as Record<string, Descriptor>
const mounts: Record<string, readonly number[]> = hardware.mounts
const zero: PointMm = Object.freeze([0, 0, 0])
const point = (x: number, y: number, z: number): PointMm => Object.freeze([x, y, z])
const vector = (v: readonly number[]) => point(v[0], v[1], v[2])
const sum = (a: readonly number[], b: readonly number[]) => point(a[0] + b[0], a[1] + b[1], a[2] + b[2])
const delta = (a: PointMm, b: PointMm) => point(a[0] - b[0], a[1] - b[1], a[2] - b[2])

// The linked head also contains carrier lift markers in the same dictionary.
export const isNozzle = (tool: Device, name: string) =>
  typeof name === 'string' && /^[A-H](?:[1-9]|1[0-2])$/.test(name) && Object.hasOwn(tool.anchors, name)

// The mount for column 4 belongs to the shared plate in column 3.
// The roof group is registered directly at the robot origin. Its actual seat
// is an anchor, so it must not also be added to the group's translation.
function origin(state: Assembly, slot: string, pose: RigPose): PointMm {
  const parent = parentOf(slot)
  if (parent) return sum(origin(state, parent, pose), localMm(state, slot))
  if (slot === 'roof') return zero
  if (slot === 'left' || slot === 'right' || slot === 'extension') {
    const z =
      slot === 'extension'
        ? 0
        : slot === 'right' && heads.includes(state.left?.part ?? '')
          ? pose.left
          : pose[slot]
    const base = sum(sum(mounts.gantry, mounts.carriage), mounts[slot])
    return sum(base, point(pose.x, pose.y, z))
  }
  return sum(mounts[slot], localMm(state, slot))
}

// Run views own labels and annotations. A view references existing attachment
// objects so inventory and geometry are never duplicated by a protocol.
export type LabwareScope = {
  active: () => boolean
  physical: Labware
  view: (item: Labware) => Labware
  module: (item: Device) => Device
  bind: (item: Labware) => Labware
}

// A definition can bind a registered model only. Compare the dimensions and
// every local marker before a binding, label or session mutation is visible.
export type DefinitionInput = Readonly<{
  namespace:string; version:number; parameters:{loadName:string; isTiprack?:boolean}
  dimensions?: {xDimension:number; yDimension:number; zDimension:number}
  wells: Readonly<Record<string,unknown>>
}>
export function matchDefinition(ware:Labware | null | undefined, input:DefinitionInput, adapter = false) {
  if (!ware?.valid || !input || !input.parameters || input.parameters.loadName !== ware.load_name ||
      input.namespace !== ware.namespace || input.version !== ware.version || (adapter && !ware.is_adapter))
    throw new CommandError('LabwareNotLoadedError')
  const size = input.dimensions, reference = ware.sizeMm
  if (!size || !reference || reference[0] !== size.xDimension || reference[1] !== size.yDimension ||
      reference[2] !== size.zDimension || input.parameters.isTiprack !== ware.is_tiprack ||
      !input.wells || Object.keys(input.wells).length !== ware.wells().length)
    throw new CommandError('DefinitionMismatch')
  for (const well of ware.wells()) {
    const item = input.wells[well.well_name]
    if (!item || typeof item !== 'object') throw new CommandError('DefinitionMismatch')
    const row = item as Record<string,unknown>
    if (row.x !== well.localMm[0] || row.y !== well.localMm[1] || row.z !== well.localMm[2] ||
        row.depth !== well.depthMm || row.totalLiquidVolume !== well.max_volume ||
        (row.diameter ?? null) !== well.diameter || (row.xDimension ?? null) !== well.length ||
        (row.yDimension ?? null) !== well.width) throw new CommandError('DefinitionMismatch')
  }
  return ware
}
export type StackRequest = {load_name:string; quantity:number; namespace?:string|null; version?:number|null}
export function matchLids(start:Labware | null | undefined, options:StackRequest) {
  if (!Number.isSafeInteger(options.quantity) || options.quantity < 1) throw new CommandError('InvalidStackSize')
  let lid = start
  const layers:Labware[] = []
  for (let i=0; i<options.quantity; i++) {
    if (!lid?.valid || !description(lid.device.part).lid || lid.load_name !== options.load_name ||
      (options.namespace != null && options.namespace !== lid.namespace) ||
      (options.version != null && options.version !== lid.version)) throw new CommandError('LidNotLoadedError')
    layers.push(lid)
    lid = lid.child
  }
  if (lid) throw new CommandError('InvalidStackSize')
  return layers
}

export class Labware {
  readonly device: Device
  readonly sizeMm?: PointMm
  readonly grip?: Grip
  readonly load_name: string
  readonly version?: number
  readonly is_tiprack: boolean
  #geometry?: Descriptor
  #index: SpatialIndex
  #wells?: readonly Well[]
  #byName?: Readonly<Record<string, Well>>
  readonly #scope?: LabwareScope
  constructor(index: SpatialIndex, device: Device, scope?: LabwareScope) {
    this.#scope = scope
    this.#index = index
    this.device = device
    const geometry = definitions[device.part]
    this.#geometry = geometry
    const empty = device.part === 'rack' || device.part === 'covered'
    const { sharedRack } = source
    this.sizeMm = empty
      ? point(
          sharedRack.footprint[0],
          sharedRack.footprint[1],
          device.part === 'rack' ? sharedRack.rack : sharedRack.covered,
        )
      : geometry && vector(geometry.size)
    const grip = empty ? { ...sharedRack.grip, source: 'definition' as const } : geometry?.grip
    if (grip) this.grip = Object.freeze({ ...grip, centerMm: vector(grip.centerMm) })
    this.load_name = geometry?.model ?? device.part
    this.version = geometry?.version
    this.is_tiprack = tips.includes(device.part) || empty
    Object.freeze(this)
  }
  get id() {
    return this.device.id
  }
  get physical(): Labware {
    return this.#scope?.physical ?? this
  }
  get valid() {
    return this.device.valid && (this.#scope?.active() ?? true)
  }
  get mount() {
    return this.device.mount
  }
  get parent(): Device | Labware | string {
    const parent = this.device.assemblyParent
    if (typeof parent !== 'string') {
      if (this.mount.endsWith('4') && parent.part === 'staging') return this.mount
      if (/^[A-D]3\+$/.test(this.mount) && ['staging', 'stacker'].includes(parent.part)) return parent.mount
    }
    if (typeof parent === 'string') return parent
    const ware = this.#index.labware(parent)
    return ware ? this.#scope?.view(ware) ?? ware : this.#scope?.module(parent) ?? parent
  }
  get children(): readonly Labware[] {
    if (!this.valid) throw new CommandError('LabwareNotLoadedError')
    return Object.freeze(this.device.children.flatMap(d => {
      const ware = this.#index.labware(d)
      return ware ? this.#scope?.view(ware) ?? ware : []
    }))
  }
  get localMm() {
    return this.#index.localMm(this.device)
  }
  worldMm(pose?: RigPose) {
    return this.#index.worldMm(this.device, pose)
  }
  #label?: string
  #rows?: ReturnType<typeof grouped>
  #columns?: ReturnType<typeof grouped>
  get api_version() {
    return API_VERSION
  }
  get namespace() {
    return description(this.device.part).namespace
  }
  get uri() {
    return this.namespace + '/' + this.load_name + '/' + this.version
  }
  get name() {
    return this.#label || this.load_name
  }
  bindLabel(label?: string | null) {
    if (!this.valid) throw new CommandError('LabwareNotLoadedError')
    if (label != null && typeof label !== 'string') throw new CommandError('TypeError')
    this.#label = label || undefined
    return this
  }
  get display_name(): string {
    const parent = this.parent
    const location = typeof parent === 'string' ? 'slot ' + parent
      : parent instanceof Labware ? parent.display_name
      : (parent.definition?.displayName ?? parent.part) + ' on slot ' + parent.mount
    const display = this.#label || (this.#geometry ? description(this.device.part).displayName : this.load_name)
    return display + ' on ' + location
  }
  get parameters() {
    return description(this.device.part).parameters
  }
  get quirks() {
    return this.parameters.quirks ?? Object.freeze([])
  }
  get is_adapter() {
    return !!this.#geometry && description(this.device.part).adapter
  }
  get tip_length() {
    if (!this.is_tiprack) throw new CommandError('LabwareIsNotTipRackError')
    const length = this.parameters.tipLength
    if (length === undefined) throw new CommandError('MissingTipLength')
    return length
  }
  get separate_calibration() {
    return false
  }
  get calibrated_offset() {
    return new Point(...this.worldMm())
  }
  get highest_z() {
    if (!this.sizeMm) throw new CommandError('MissingLabwareDimensions')
    return this.worldMm()[2] + this.sizeMm[2]
  }
  get magdeck_engage_height() {
    return this.parameters.magneticModuleEngageHeight ?? null
  }
  get child(): Labware | null {
    return this.children[0] ?? null
  }
  async load_labware(options: {
    name: string; label?: string | null; lid?: string | null; namespace?: string | null
    version?: number | null; lid_namespace?: string | null; lid_version?: number | null
  }): Promise<Labware> {
    const { name, label, namespace, version, lid, lid_namespace, lid_version } = options
    const child = this.child
    if (!child || child.load_name !== name || (namespace != null && namespace !== child.namespace) ||
        (version != null && version !== child.version)) throw new CommandError('LabwareNotLoadedError')
    if (lid != null || lid_namespace != null || lid_version != null) {
      const cover = child.child
      if (!cover || cover.load_name !== lid || (lid_namespace != null && lid_namespace !== cover.namespace) ||
          (lid_version != null && lid_version !== cover.version)) throw new CommandError('LidNotLoadedError')
    }
    if (label != null && typeof label !== 'string') throw new CommandError('TypeError')
    const bound = this.#scope?.bind(child) ?? child
    if (lid != null && child.child) this.#scope?.bind(child.child)
    return bound.bindLabel(label)
  }
  async load_labware_from_definition({definition,label}: {definition: DefinitionInput; label?: string|null}) {
    const child = matchDefinition(this.child,definition)
    return this.load_labware({name:child.load_name, label})
  }
  async load_lid_stack(options:StackRequest) {
    if (!this.valid) throw new CommandError('LabwareNotLoadedError')
    const layers = matchLids(this.child,options)
    return layers.map(ware => this.#scope?.bind(ware) ?? ware)[0]
  }
  __getitem__({ key }: { key: string }) {
    if (typeof key !== 'string') throw new CommandError('TypeError')
    return this.well({ idx: key })
  }
  well({ idx }: { idx: number | string }) {
    return this.wells({ args: [idx] })[0]
  }
  wells_by_index() {
    return this.wells_by_name()
  }
  #grid(axis: 'row' | 'column') {
    const wells = this.wells()
    return axis === 'row'
      ? (this.#rows ??= grouped(wells, axis))
      : (this.#columns ??= grouped(wells, axis))
  }
  rows(options: Selection = {}) {
    const grid = this.#grid('row')
    return select(grid.values, () => grid.byName, options)
  }
  rows_by_name() {
    return this.#grid('row').byName
  }
  rows_by_index() {
    return this.rows_by_name()
  }
  columns(options: Selection = {}) {
    const grid = this.#grid('column')
    return select(grid.values, () => grid.byName, options)
  }
  columns_by_name() {
    return this.#grid('column').byName
  }
  columns_by_index() {
    return this.columns_by_name()
  }
  next_tip({ num_tips = 1, starting_tip, nozzle_map }: {
    num_tips?: number; starting_tip?: Well | null; nozzle_map?: object | null
  } = {}): Well | null {
    if (!this.is_tiprack) throw new CommandError('LabwareIsNotTipRackError')
    if (nozzle_map != null) throw new CommandError('UnsupportedNozzleMap')
    if (![1, 8, 96].includes(num_tips)) throw new CommandError('UnknownNozzleLayout')
    const wells = this.wells()
    const first = starting_tip?.parent === this ? starting_tip.index : 0
    for (let i = first; i + num_tips <= wells.length; i++) {
      if (i % num_tips === 0 && wells.slice(i, i + num_tips).every(well => well.has_tip)) return wells[i]
    }
    return null
  }
  async reset() {
    if (!this.valid) throw new CommandError('LabwareNotLoadedError')
    this.#index.updateRack(this.physical, true)
  }
  async set_empty() {
    if (!this.valid) throw new CommandError('LabwareNotLoadedError')
    this.#index.updateRack(this.physical, false)
  }
  #member(reference: string | Well) {
    const well = typeof reference === 'string' ? this.__getitem__({ key: reference }) : reference
    if (!(well instanceof Well) || this.wells()[well.index] !== well) throw new CommandError('KeyError')
    return well
  }
  async load_empty({ wells }: { wells: readonly (Well | string)[] }) {
    const selected = wells.map(w => this.#member(w))
    for (const well of selected) well[setVirtualVolume](null, 0)
  }
  async load_liquid({ wells, liquid, volume }: { wells: readonly (Well | string)[]; volume: number; liquid: Liquid }) {
    await this.load_liquid_by_well({ volumes: new Map(wells.map(w => [w, volume])), liquid })
  }
  async load_liquid_by_well({ volumes, liquid }: { volumes: ReadonlyMap<string | Well, number>; liquid: Liquid }) {
    if (!(liquid instanceof Liquid)) throw new CommandError('InvalidLiquid')
    const pending = new Map<Well, number>()
    for (const [ref, volume] of volumes) {
      const well = this.#member(ref)
      finite(volume, 0)
      if (volume > well.max_volume) throw new CommandError('WellCapacityExceeded')
      pending.set(well, volume)
    }
    // Validate the entire selection before replacing any virtual record.
    for (const [well, volume] of pending) well[setVirtualVolume](liquid, volume)
  }
  wells(options: Selection = {}): readonly Well[] {
    if (!this.valid) throw new Error('Detached labware')
    if (!this.#wells) {
      // Unfilled display racks only have seat markers. Do not invent depths.
      const entries = this.#geometry
        ? this.#geometry.wells.map(
            ([name, x, y, z, depth], i) => new Well(this.#index, this, name, point(x, y, z), depth, i),
          )
        : hardware.seatsMm.map(
            (seat, i) => new Well(this.#index, this, source.sharedRack.order[i], vector(seat), undefined, i),
          )
      this.#wells = Object.freeze(entries)
    }
    return select(this.#wells, () => this.wells_by_name(), options)
  }
  wells_by_name(): Readonly<Record<string, Well>> {
    const wells = this.wells()
    return (this.#byName ??= Object.freeze(Object.fromEntries(wells.map((w) => [w.well_name, w]))))
  }
  tips(): readonly Tip[] {
    return Object.freeze(this.wells().flatMap((w) => w.tip ?? []))
  }
}

const setVirtualVolume = Symbol('setVirtualVolume')
const replenish = Symbol('replenish')
export class Well {
  readonly id: string
  readonly well_name: string
  readonly parent: Labware
  readonly localMm: PointMm
  readonly depthMm?: number
  readonly seatMm?: PointMm
  readonly index: number
  #tip?: Tip
  #liquid?: Readonly<{ liquid: Liquid | null; volume: number }>
  [setVirtualVolume](liquid: Liquid | null, volume: number) {
    this.#liquid = Object.freeze({ liquid, volume })
  }
  get api_version() {
    return this.parent.api_version
  }
  get display_name() {
    return this.well_name + ' of ' + this.parent.display_name
  }
  get #shape() {
    const def = description(this.parent.device.part)
    return def.shapes[def.shapeByWell?.[this.index] ?? 0]
  }
  get depth() {
    if (this.depthMm === undefined) throw new CommandError('MissingWellGeometry')
    return this.depthMm
  }
  get diameter() {
    return this.#shape.diameter ?? null
  }
  get length() {
    return this.#shape.xDimension ?? null
  }
  get width() {
    return this.#shape.yDimension ?? null
  }
  get max_volume() {
    return this.#shape.totalLiquidVolume
  }
  #at(offset: number) {
    const [x, y, z] = this.worldMm()
    return new Location(new Point(x, y, z + finite(offset)), this)
  }
  bottom({ z = 0 }: { z?: number } = {}) {
    if (this.depthMm === undefined) throw new CommandError('MissingWellGeometry')
    return this.#at(z)
  }
  top({ z = 0 }: { z?: number } = {}) {
    return this.#at(this.depth + finite(z))
  }
  center() {
    return this.#at(this.depth / 2)
  }
  from_center_cartesian({ x, y, z }: Point) {
    const center = this.center().point
    const length = this.length ?? this.diameter
    const width = this.width ?? this.diameter
    if (length === null || width === null) throw new CommandError('MissingWellGeometry')
    return new Point(
      center.x + finite(x) * length / 2,
      center.y + finite(y) * width / 2,
      center.z + finite(z) * this.depth / 2,
    )
  }
  meniscus({ z = 0, target = 'end' }: { z?: number; target?: MeniscusTarget } = {}) {
    if (!this.valid) throw new CommandError('LabwareNotLoadedError')
    if (!['start', 'end', 'dynamic'].includes(target)) throw new CommandError('InvalidMeniscusTarget')
    return new Location(new Point(0, 0, z), this, target)
  }
  async load_liquid({ liquid, volume }: { liquid: Liquid; volume: number }) {
    await this.parent.load_liquid({ wells: [this], liquid, volume })
  }
  replaceAnnotation(before: typeof this.virtualLiquid, after: NonNullable<typeof this.virtualLiquid>) {
    if (this.virtualLiquid !== before) throw new CommandError('StaleAnnotation')
    if (after.liquid !== null && !(after.liquid instanceof Liquid)) throw new CommandError('InvalidLiquid')
    if (finite(after.volume, 0) > this.max_volume) throw new CommandError('WellCapacityExceeded')
    this[setVirtualVolume](after.liquid, after.volume)
  }
  get virtualLiquid() {
    if (!this.valid) throw new CommandError('LabwareNotLoadedError')
    return this.#liquid
  }
  has_tracked_liquid() {
    return this.virtualLiquid !== undefined
  }
  current_liquid_volume() {
    const state = this.virtualLiquid
    if (!state) throw new CommandError('LiquidHeightUnknownError')
    return state.volume
  }
  constructor(
    index: SpatialIndex,
    owner: Labware,
    name: string,
    local: PointMm,
    depth: number | undefined,
    i: number,
  ) {
    this.id = JSON.stringify([owner.id, 'well', name])
    this.index = i
    this.parent = owner
    this.well_name = name
    this.localMm = local
    this.depthMm = depth
    if (owner.is_tiprack) {
      this.seatMm = vector(hardware.seatsMm[i])
      if (owner.physical === owner && tips.includes(owner.device.part)) this.#tip = new Tip(index, this)
    }
    Object.freeze(this)
  }
  get valid() {
    return this.parent.valid
  }
  get physical(): Well {
    return this.parent.physical === this.parent ? this : this.parent.physical.wells()[this.index]
  }
  get tip(): Tip | undefined {
    if (this.parent.physical !== this.parent) return this.physical.tip
    return this.#tip?.parent === this ? this.#tip : undefined
  }
  [replenish](index: SpatialIndex, generation: number) {
    this.#tip = new Tip(index, this, generation)
  }
  get has_tip() {
    return this.tip !== undefined
  }
  worldMm(pose?: RigPose) {
    return sum(this.parent.worldMm(pose), this.localMm)
  }
}

export class Tip {
  readonly id: string
  readonly origin: Well
  readonly #index: SpatialIndex
  constructor(index: SpatialIndex, origin: Well, generation?: number) {
    this.origin = origin
    this.id = JSON.stringify([origin.parent.id, 'tip', origin.well_name, ...(generation ? [generation] : [])])
    this.#index = index
    Object.freeze(this)
  }
  get valid() {
    return this.origin.valid && !this.#index.retired(this)
  }
  get parent(): Device | Well | undefined {
    if (!this.valid) return
    return this.#index.attachment(this)?.tool ?? this.origin
  }
  get nozzle() {
    return this.#index.attachment(this)?.nozzle
  }
  get localMm(): PointMm {
    if (!this.valid) throw new Error('Unavailable tip')
    const attachment = this.#index.attachment(this)
    return attachment
      ? tipMouthMm(attachment.tool, attachment.nozzle)
      : delta(this.origin.seatMm!, this.origin.localMm)
  }
  get lengthMm() {
    return tipLengthMm(this.origin.parent.device.part)
  }
  outletWorldMm(pose?: RigPose): PointMm {
    const [x, y, z] = this.worldMm(pose)
    return point(x, y, z - this.lengthMm)
  }
  worldMm(pose?: RigPose): PointMm {
    if (!this.valid) throw new Error('Unavailable tip')
    const attachment = this.#index.attachment(this)
    return attachment
      ? sum(this.#index.worldMm(attachment.tool, pose), this.localMm)
      : sum(this.origin.parent.worldMm(pose), this.origin.seatMm!)
  }
}

export type TipMatch = Readonly<{ tip: Tip; nozzle: string }>
type Attachment = Readonly<{ tool: Device; nozzle: string; layout?: string }>
export class SpatialIndex {
  readonly #tree: Devices
  readonly #wares = new WeakMap<Device, Labware>()
  readonly #attached = new Map<Tip, Attachment>()
  readonly #discarded = new Map<Labware, Set<Well>>()
  readonly #retired = new WeakSet<Tip>()
  #generation = 0
  #beforeChange?: () => void
  #afterChange?: () => void
  addChangeHook(before: () => void, after: () => void) {
    if (this.#beforeChange) throw new Error('Spatial change hook already registered')
    this.#beforeChange = before
    this.#afterChange = after
  }
  updateRack(rack: Labware, refill: boolean) {
    if (this.labware(rack.device) !== rack) throw new CommandError('InvalidLabware')
    if (!tips.includes(rack.device.part)) throw new CommandError('LabwareIsNotTipRackError')
    for (const tip of this.#attached.keys())
      if (tip.origin.parent === rack) throw new CommandError('TipsStillAttached')
    const vacancies = this.#discarded.get(rack)
    const available = rack.tips()
    if (refill ? !vacancies?.size : !available.length) return
    this.#beforeChange?.()
    if (refill) {
      this.#generation++
      for (const well of vacancies!) well[replenish](this, this.#generation)
      this.#discarded.delete(rack)
    } else {
      for (const tip of available) this.#retired.add(tip)
      this.#discarded.set(rack, new Set(rack.wells()))
    }
    this.#afterChange?.()
  }
  constructor(tree: Devices) {
    this.#tree = tree
  }
  #assert(device: Device) {
    if (this.#tree.byId(device.id) !== device) throw new Error('Foreign or detached instance')
  }
  labware(owner: string | Device): Labware | undefined {
    const device = typeof owner === 'string' ? this.#tree.at(owner) : owner
    if (!device) return
    this.#assert(device)
    if (!Object.hasOwn(definitions, device.part) && device.part !== 'rack' && device.part !== 'covered')
      return
    const known = this.#wares.get(device)
    if (known) return known
    const wrapper = new Labware(this, device)
    this.#wares.set(device, wrapper)
    return wrapper
  }
  localMm(device: Device): PointMm {
    this.#assert(device)
    return this.#tree.blockAt(device.mount) === device
      ? zero
      : vector(localMm(this.#tree.assembly, device.mount))
  }
  worldMm(device: Device, pose = this.#tree.pose): PointMm {
    this.#assert(device)
    return origin(this.#tree.assembly, device.mount, pose)
  }
  anchorMm(device: Device, name: string, pose = this.#tree.pose): PointMm | undefined {
    this.#assert(device)
    if (!Object.hasOwn(device.anchors, name)) return
    const xyz = sum(this.worldMm(device, pose), device.anchors[name])
    if (device.part === 'grip' && name !== 'base') return sum(xyz, [0, 0, pose.extension])
    return xyz
  }

  // Attachments are visual subnodes. A changed identity at either end drops
  // the temporary binding. Moving a rack without replacing it preserves it.
  reconcile() {
    for (const [tip, { tool }] of this.#attached) if (!tip.valid || !tool.valid) this.#attached.delete(tip)
    for (const rack of this.#discarded.keys()) if (!rack.valid) this.#discarded.delete(rack)
  }
  retired(tip: Tip) {
    return this.#retired.has(tip)
  }
  get hasMissingTips() {
    return this.#discarded.size > 0
  }
  *vacancies() {
    for (const [rack, wells] of this.#discarded) {
      yield { rack, indices: Array.from(wells, (well) => well.index) }
    }
  }
  // The vacancy belongs to the original rack identity, even if the rack
  // moves. A refill creates fresh objects and never revives stale handles.
  discardTips(tool: Device, matches: readonly TipMatch[]) {
    if (this.heldTips(tool).length !== matches.length) throw new Error('Changed attachment group')
    this.applyTips(tool, matches, false)
    for (const { tip } of matches) {
      this.#retired.add(tip)
      const rack = tip.origin.parent
      const empty = this.#discarded.get(rack) ?? new Set<Well>()
      empty.add(tip.origin)
      this.#discarded.set(rack, empty)
    }
  }
  resetTipRacks() {
    if (this.#attached.size) throw new Error('TipsStillAttached')
    if (!this.hasMissingTips) return false
    this.#generation++
    for (const wells of this.#discarded.values())
      for (const well of wells) well[replenish](this, this.#generation)
    this.#discarded.clear()
    return true
  }
  attachment(tip: Tip) {
    return this.#attached.get(tip)
  }
  tipAt(tool: Device, nozzle: string) {
    this.#assert(tool)
    for (const [tip, item] of this.#attached) if (item.tool === tool && item.nozzle === nozzle) return tip
    return undefined
  }
  heldTips(tool: Device): readonly TipMatch[] {
    this.#assert(tool)
    const held: TipMatch[] = []
    for (const [tip, a] of this.#attached)
      if (a.tool === tool) held.push(Object.freeze({ tip, nozzle: a.nozzle }))
    return Object.freeze(held)
  }
  // Validate the entire group again at commit. No map entry changes until all
  // identities, seats and nozzle claims still match the prepared snapshot.
  applyTips(tool: Device, matches: readonly TipMatch[], attach: boolean, layout?: string) {
    this.#assert(tool)
    if (
      !matches.length ||
      new Set(matches.map((m) => m.tip)).size !== matches.length ||
      new Set(matches.map((m) => m.nozzle)).size !== matches.length
    )
      throw new Error('Invalid tip group')
    for (const { tip, nozzle } of matches) {
      const rack = this.labware(tip.origin.parent.device)
      if (rack !== tip.origin.parent || !tip.valid || (attach && rack.wells()[tip.origin.index]?.tip !== tip))
        throw new Error('Unavailable tip')
      if ((tool.mount !== 'left' && tool.mount !== 'right') || !isNozzle(tool, nozzle))
        throw new Error('Missing nozzle')
      const held = this.tipAt(tool, nozzle)
      if (attach && held) throw new Error('Occupied nozzle')
      if (!attach && held !== tip) throw new Error('Tip not attached')
    }
    if (layout && this.heldTips(tool).length !== (attach ? 0 : matches.length))
      throw new Error('Changed attachment group')
    for (const { tip, nozzle } of matches) {
      if (attach) this.#attached.set(tip, Object.freeze({ tool, nozzle, layout }))
      else this.#attached.delete(tip)
    }
  }
  attachTip(tip: Tip, tool: Device, nozzle: string) {
    this.applyTips(tool, [{ tip, nozzle }], true)
  }
  returnTip(tip: Tip) {
    const current = this.#attached.get(tip)
    if (!current) throw new Error('Tip not attached')
    this.applyTips(current.tool, [{ tip, nozzle: current.nozzle }], false, current.layout)
  }
  #gripper(ware: Labware) {
    if (this.labware(ware.device) !== ware) throw new Error('Invalid labware')
    const grip = this.#tree.at('extension')
    if (!grip || grip.part !== 'grip') throw new Error('GripperNotAttached')
    return grip
  }
  // An immutable snapshot for transient carrying. The renderer can follow it
  // without changing the live assembly. Only the runtime commits a placement.
  carry(ware: Labware, pose = this.#tree.pose) {
    const parent = this.#gripper(ware)
    const initial = this.#tree.assembly
    const local = delta(ware.worldMm(pose), this.anchorMm(parent, 'jawCenter', pose)!)
    const check = () => {
      if (initial !== this.#tree.assembly) throw new Error('StaleLayout')
    }
    return Object.freeze({
      parent,
      localMm: local,
      worldMm: (p = this.#tree.pose) => {
        check()
        return sum(this.anchorMm(parent, 'jawCenter', p)!, local)
      },
      release: (to: string) => {
        check()
        return this.transfer(ware, to).next
      },
    })
  }
  transfer(ware: Labware, to: string) {
    this.#gripper(ware)
    const initial = this.#tree.assembly
    const next = change(initial, { kind: 'move', from: ware.mount, to })
    const parentId = (slot: string) => {
      const parent = parentOf(slot)
      if (!parent) return slot
      if (slot.endsWith('+')) return this.#tree.blockAt(parent)?.id ?? initial[parent]!.id
      return initial[parent]!.id
    }
    const pose = this.#tree.pose
    return Object.freeze({
      fromMm: ware.worldMm(pose),
      toMm: origin(next, to, pose),
      next,
      sourceParentId: parentId(ware.mount),
      targetParentId: parentId(to),
    })
  }
}
