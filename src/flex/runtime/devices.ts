import catalog from '../../../data/definitions/hardware.json' with { type: 'json' }
import geometry from '../../../data/kinematics/anchors.json' with { type: 'json' }
import { deck, parentOf, reservedBy, usbPort, type Assembly } from './assembly.ts'

type Joint = Readonly<{ kind: string; axis?: string; rangeMm?: readonly number[]; clips?: readonly string[] }>
type Registration = {
  id: string
  model: string
  kind: string
  anchors: Record<string, number[]>
  joints: Record<string, Joint>
}
type Definition = Readonly<{
  id: string
  kind: string
  model: string
  hardwareRevision: string | null
  displayName: string
  dimensionsMm?: Readonly<Record<string, number>> | readonly number[]
  sources: readonly string[]
}>
function freeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    for (const x of Object.values(v)) freeze(x)
    Object.freeze(v)
  }
  return v
}
const parts: Record<string, Registration> = freeze(geometry.parts)
const definitions: Record<string, Definition> = freeze(catalog.definitions)
export const robotGeometry = parts.robot
export const definitionFor = (part: string) => definitions[parts[part]?.id]

export type MechanicalState = Readonly<{
  lid_position?: 'open' | 'closed'
  is_lid_on?: boolean
  labware_latch_status?: 'open' | 'closed' | 'unknown'
  jawWidthMm?: number
}>
export function initialState(part: string): MechanicalState {
  switch (part) {
    case 'cycler': return { lid_position: 'open' }
    case 'reader': return { is_lid_on: false }
    case 'shaker': return { labware_latch_status: 'unknown' }
    case 'grip': return { jawWidthMm: parts.grip.joints.jaws.rangeMm![0] }
    default: return {}
  }
}

export class Device {
  readonly id: string
  readonly part: string
  protected readonly tree: Devices
  constructor(tree: Devices, id: string, part: string) {
    this.tree = tree
    this.id = id
    this.part = part
  }
  get valid() { return this.tree.byId(this.id) === this }
  get definition() { return definitionFor(this.part) }
  get model() { return this.definition?.model ?? this.part }
  get anchors(): Readonly<Record<string, readonly number[]>> { return parts[this.part]?.anchors ?? {} }
  get joints(): Readonly<Record<string, Joint>> { return parts[this.part]?.joints ?? {} }
  get mount(): string {
    if (!this.valid) throw new Error('Detached hardware instance')
    return this.tree.slotOf(this.id)
  }
  get parent(): Device | string {
    const parent = parentOf(this.mount)
    return parent ? this.tree.at(parent)! : this.mount
  }
  get children() { return this.tree.children(this.mount) }
  get usbPort() { return usbPort(this.tree.assembly, this.mount) }
  get state() { return this.tree.stateOf(this) }
}

export type DeviceFactory = (tree: Devices, id: string, part: string) => Device

// Views are keyed by instance ID, never by slot or by model. Replacing an
// object (even at the same address) invalidates all handles to the old one.
export class Devices {
  private current: Assembly = {}
  private instances = new Map<string, Device>()
  private slots = new Map<string, string>()
  private states = new Map<Device, MechanicalState>()
  private readonly factory: DeviceFactory
  constructor(factory: DeviceFactory = (t, id, part) => new Device(t, id, part)) {
    this.factory = factory
  }
  get assembly() { return this.current }
  reconcile(next: Assembly) {
    if (next === this.current) return
    const instances = new Map<string, Device>()
    const slots = new Map<string, string>()
    const states = new Map<Device, MechanicalState>()
    for (const [slot, item] of Object.entries(next)) {
      if (!item) continue
      if (instances.has(item.id)) throw new Error('Duplicate instance ID')
      const old = this.instances.get(item.id)
      const obj = old?.part === item.part ? old : this.factory(this, item.id, item.part)
      slots.set(item.id,slot)
      instances.set(item.id,obj)
      states.set(obj,this.states.get(obj) ?? Object.freeze(initialState(obj.part)))
    }
    this.instances = instances
    this.slots = slots
    this.states = states
    this.current = next
  }
  stateOf(obj: Device) {
    const value = this.states.get(obj)
    if (!value) throw new Error('Detached hardware instance')
    return value
  }
  commit(obj: Device, changes: MechanicalState) {
    this.states.set(obj,Object.freeze({...this.stateOf(obj), ...changes}))
  }
  slotOf(id: string) { return this.slots.get(id)! }
  byId(id: string) { return this.instances.get(id) }
  at(slot: string) {
    const item = this.current[slot]
    return item && this.instances.get(item.id)
  }
  children(slot: string) {
    return [...this.instances.values()].filter(obj => parentOf(obj.mount) === slot)
  }
  get all() { return [...this.instances.values()] }
  get modules() { return this.all.filter(d => d.definition?.kind === 'module' || d.part.startsWith('stacker')) }
  get deck() {
    return Object.fromEntries(deck.map(slot => {
      const owner = reservedBy(this.current,slot)
      const item = this.at(slot)
      const component = this.at(owner ?? slot)
      const module = component && this.modules.includes(component) ? component : undefined
      return [slot, { slot, item, module, reservedBy: owner }]
    })) as Record<string, { slot: string; item?: Device; module?: Device; reservedBy?: string }>
  }
}
