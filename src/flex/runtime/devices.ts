import { InstanceTree, type Placement } from './instances.ts'
import { plus, type Point } from '../motion/gripper.ts'
import hw from '../data/hardware.ts'
import catalog from '../../../data/definitions/hardware.json' with { type: 'json' }
import geometry from '../../../data/kinematics/anchors.json' with { type: 'json' }
import { deck, parentOf, localMm, reservedBy, usbPort, type Assembly } from './assembly.ts'
import { home, type RigPose } from '../motion/gantry.ts'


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
  channels?: number
  nominalCapacityUl?: number
  nozzleLayouts?: Readonly<Record<string, readonly string[]>>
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

// A single flex-static/1 item also encodes the fitted accessories. Keep the
// carrier's definition stable while the assembly retains the full fixture key.
function carrierPart(part: string) {
  if (part === 'stackerMagnetic' || part === 'stackerChute' || part === 'stackerChuteCovered')
    return 'stacker'
  if (part === 'stagingMagnetic' || part === 'chuteStaging' || part === 'chuteStagingCovered')
    return 'staging'
  return part
}

export type MechanicalState = Readonly<{
  lid_position?: 'open' | 'closed'
  is_lid_on?: boolean
  labware_latch_status?: 'open' | 'closed' | 'unknown'
  jawWidthMm?: number
  shakeSpeedRpm?: number
  targetTemperature?: number | null
  temperatureStatus?: 'idle' | 'changing' | 'holding'
  ventOpen?: boolean
  pumpMode?: 'power'|'pressure'|'off'
  pumpIndicator?: number | null
  lidTarget?: number | null
  lidTemperatureStatus?: 'idle' | 'changing' | 'holding'
}>
export function initialState(part: string): MechanicalState {
  switch (part) {
    case 'cycler':
      return { lid_position: 'open' }
    case 'reader':
      return { is_lid_on: false }
    case 'shaker':
      return { labware_latch_status: 'unknown' }
    case 'grip':
      return { jawWidthMm: parts.grip.joints.jaws.rangeMm![0] }
    default:
      return {}
  }
}

// The outer column is the public address of the tower. Its physical
// carrier, serialized mount and loadModule request remain in column 3.
export function bindingSlot(model:string,mount:string) {
  return model==='flexStackerModuleV1' ? mount[0]+'4' : mount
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
  get valid() {
    return this.tree.byId(this.id) === this
  }
  get definition() {
    return definitionFor(this.part)
  }
  get model() {
    return this.definition?.model ?? this.part
  }
  get anchors(): Readonly<Record<string, readonly number[]>> {
    return parts[this.part]?.anchors ?? {}
  }
  get joints(): Readonly<Record<string, Joint>> {
    return parts[this.part]?.joints ?? {}
  }
  get mount(): string {
    if (!this.valid) throw new Error('Detached hardware instance')
    return this.tree.slotOf(this.id)
  }
  get bindingSlot() {
    return bindingSlot(this.model,this.mount)
  }
  get parent(): Device | string {
    return this.assemblyParent
  }
  // The assembly preserves physical carriers even when an API object
  // exposes the addressable deck slot as its parent.
  get assemblyParent(): Device | string {
    const slot = this.mount
    if (this.tree.blockAt(slot) === this) return this.tree.at(slot)!
    const parent = parentOf(slot)
    if (!parent) return slot
    if (slot.endsWith('+')) return this.tree.blockAt(parent) ?? this.tree.at(parent)!
    return this.tree.at(parent)!
  }
  get children(): Device[] {
    return this.tree.children(this)
  }
  get usbPort() {
    const slot = this.mount
    return this.part === 'magnetic' ? undefined : usbPort(this.tree.assembly, slot)
  }
  get state() {
    return this.tree.stateOf(this)
  }
}

export type DeviceFactory = (tree: Devices, id: string, part: string) => Device

// Views are keyed by instance ID, never by slot or by model. Replacing an
// object (even at the same address) invalidates all handles to the old one.
export class Devices {
  private poseSource: () => RigPose = () => home
  setPoseSource(source: () => RigPose) {
    this.poseSource = source
  }
  get pose(): RigPose {
    return { ...this.poseSource() }
  }
  private current: Assembly = {}
  private instances = new Map<string, Device>()
  private slots = new Map<string, string>()
  private states = new Map<Device, MechanicalState>()
  private blocks = new Map<Device, Device>()
  private readonly factory: DeviceFactory
  constructor(factory: DeviceFactory = (t, id, part) => new Device(t, id, part)) {
    this.factory = factory
  }
  get assembly() {
    return this.current
  }
  reconcile(next: Assembly) {
    if (next === this.current) return
    const instances = new Map<string, Device>()
    const slots = new Map<string, string>()
    const states = new Map<Device, MechanicalState>()
    const blocks = new Map<Device, Device>()
    const register = (slot: string, id: string, part: string, old?: Device) => {
      if (instances.has(id)) throw new Error('Duplicate instance ID')
      const obj = old?.part === part && old.id === id ? old : this.factory(this, id, part)
      slots.set(id, slot)
      instances.set(id, obj)
      states.set(obj, this.states.get(obj) ?? Object.freeze(initialState(obj.part)))
      return obj
    }
    for (const [slot, item] of Object.entries(next)) {
      if (!item) continue
      const old = this.instances.get(item.id)
      const previous = old && this.at(old.mount) === old ? old : undefined
      register(slot, item.id, carrierPart(item.part), previous)
    }
    // Real assembly IDs have priority over derived child IDs, including IDs
    // imported from old saves. A removed child handle never reattaches itself.
    for (const [slot, item] of Object.entries(next)) {
      if (item?.part !== 'stackerMagnetic' && item?.part !== 'stagingMagnetic') continue
      const carrier = instances.get(item.id)!
      const previous = this.blocks.get(carrier)
      let id = previous?.id ?? item.id + '/magnetic'
      while (instances.has(id)) id += '/'
      blocks.set(carrier, register(slot, id, 'magnetic', previous))
    }
    this.instances = instances
    this.slots = slots
    this.states = states
    this.blocks = blocks
    this.current = next
  }
  stateOf(obj: Device) {
    const value = this.states.get(obj)
    if (!value) throw new Error('Detached hardware instance')
    return value
  }
  commit(obj: Device, changes: MechanicalState) {
    this.states.set(obj, Object.freeze({ ...this.stateOf(obj), ...changes }))
  }
  slotOf(id: string) {
    return this.slots.get(id)!
  }
  byId(id: string) {
    return this.instances.get(id)
  }
  at(slot: string) {
    const item = this.current[slot]
    return item && this.instances.get(item.id)
  }
  blockAt(slot: string) {
    const carrier = this.at(slot)
    return carrier && this.blocks.get(carrier)
  }
  children(owner: string | Device): Device[] {
    const parent = typeof owner === 'string' ? this.at(owner) : owner
    if (parent && !parent.valid) throw new Error('Detached hardware instance')
    return parent ? this.all.filter((obj) => obj.assemblyParent === parent) : []
  }
  get all() {
    return [...this.instances.values()]
  }
  get modules() {
    return this.all.filter((d) => d.definition?.kind === 'module')
  }
  /** The same parent/pose query interface as a sampled recording. */
  snapshot(pose=this.pose, aliases:ReadonlyMap<string,string>=new Map(), objects?:ReadonlyMap<string,Placement>) {
    const mounts=hw.mounts as Record<string,number[]>
    const points=new Map<string,Point>()
    const nodes=new Map<string,Placement>()
    const idOf=(obj:Device)=>aliases.get(obj.id)??obj.id
    // The roof GLB is authored in the body frame (machine.ts adds an identity group).
    points.set('roof',[0,0,0])
    const gantry=plus(mounts.gantry,[0,pose.y,0])
    const carriage=plus(plus(gantry,mounts.carriage),[pose.x,0,0])
    for(const [key,origin] of Object.entries(mounts)){
      let point=plus([0,0,0],origin)
      if(key==='gantry')point=gantry
      if(key==='carriage')point=carriage
      if(key==='left'||key==='right'||key==='extension'){
        point=plus(plus(carriage,origin),[0,0,pose[key]])
      }
      points.set(key,point)
    }
    const add=(obj:Device):Point=>{
      const id=idOf(obj)
      const known=nodes.get(id)
      if(known)return known.position
      const parent=obj.assemblyParent,slot=obj.mount
      const origin=typeof parent==='string'?points.get(slot):add(parent)
      if(!origin)throw Error('Missing Flex anchor '+slot)
      const local=this.blockAt(slot)===obj?[0,0,0]:localMm(this.assembly,slot)
      const position=plus(origin,local)
      nodes.set(id,{slot,parentId:typeof parent==='string'?undefined:idOf(parent),position,offDeck:false})
      for(const [name,offset] of Object.entries(obj.anchors))if(offset.length===3)
        points.set(id+'/'+name,plus(position,offset))
      return position
    }
    this.all.forEach(add)
    // Recorded objects are copied only for explicit queries, never per animation frame.
    if(objects) for (const [id,p] of objects) {
      const parent=p.slot&&parentOf(p.slot)
      const carrier=parent&&this.at(parent)
      const parentId=p.parentId??(carrier?idOf(carrier):undefined)
      nodes.set(id,{...p,parentId,position:[...p.position]})
    }
    return new InstanceTree(nodes,points)
  }
  get deck() {
    return Object.fromEntries(
      deck.map((slot) => {
        const owner = reservedBy(this.current, slot)
        const item = this.at(slot)
        const outer = /^[A-D]4$/.test(slot) ? this.at(slot[0] + '3') : undefined
        const component = outer?.part === 'stacker' ? outer : (this.blockAt(slot) ?? this.at(owner ?? slot))
        const module = component?.definition?.kind === 'module' ? component : undefined
        return [slot, { slot, item, module, reservedBy: owner }]
      }),
    ) as Record<string, { slot: string; item?: Device; module?: Device; reservedBy?: string }>
  }
}
