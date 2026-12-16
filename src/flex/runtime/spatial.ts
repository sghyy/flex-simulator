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
  constructor(index: SpatialIndex, device: Device) {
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
  get valid() {
    return this.device.valid
  }
  get mount() {
    return this.device.mount
  }
  get parent(): Device | Labware | string {
    const parent = this.device.parent
    return typeof parent === 'string' ? parent : (this.#index.labware(parent) ?? parent)
  }
  get children(): readonly Labware[] {
    return Object.freeze(this.device.children.flatMap((d) => this.#index.labware(d) ?? []))
  }
  get localMm() {
    return this.#index.localMm(this.device)
  }
  worldMm(pose?: RigPose) {
    return this.#index.worldMm(this.device, pose)
  }
  wells(): readonly Well[] {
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
    return this.#wells
  }
  wells_by_name(): Readonly<Record<string, Well>> {
    const wells = this.wells()
    return (this.#byName ??= Object.freeze(Object.fromEntries(wells.map((w) => [w.well_name, w]))))
  }
  tips(): readonly Tip[] {
    return Object.freeze(this.wells().flatMap((w) => w.tip ?? []))
  }
}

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
      if (tips.includes(owner.device.part)) this.#tip = new Tip(index, this)
    }
    Object.freeze(this)
  }
  get valid() {
    return this.parent.valid
  }
  get tip() {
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
