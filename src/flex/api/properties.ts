// In-memory metadata for the inspector. These objects never issue commands,
// select operating values, or imply that a measurement has taken place.
import { CommandError } from '../engine/errors.ts'
import { boolean, finite, positive } from './values.ts'
import type { Dependencies } from '../core/dependencies.ts'
import type { InstrumentContext } from './instrument.ts'
import type { Labware } from '../runtime/spatial.ts'

type Pair = readonly [number, number]
export class LiquidHandlingPropertyByVolume {
  private readonly initial: readonly Pair[]
  private values: Map<number, number>
  constructor(entries: readonly Pair[] = []) {
    this.initial = entries.map(([x, y]) => [finite(x, 0), finite(y)] as const)
    this.values = new Map(this.initial)
  }
  as_dict(): Readonly<Record<number, number>> { return Object.freeze(Object.fromEntries(this.values)) }
  as_list_of_tuples() { return Object.freeze([...this.values].map(p => Object.freeze(p))) }
  get_for_volume({volume}: {volume:number}) {
    finite(volume, 0)
    const sorted = [...this.values].sort(([x],[y]) => x - y)
    if (!sorted.length) throw new CommandError('EmptyProperty')
    let [x, y] = sorted[0]
    if (volume <= x) return y
    for (const [next, value] of sorted.slice(1)) {
      if (volume <= next) return y + (value - y) * (volume - x) / (next - x)
      x = next
      y = value
    }
    return y
  }
  async clear_values() { this.values.clear() }
  async delete_for_volume({volume}: {volume:number}) {
    if (!this.values.delete(finite(volume, 0))) throw new CommandError('KeyError')
  }
  async reset_values() { this.values = new Map(this.initial) }
  async set_for_all_volumes({value}: {value:number}) { this.values = new Map([[0, finite(value)]]) }
  async set_for_volume({volume, value}: {volume:number; value:number}) { this.values.set(finite(volume, 0), finite(value)) }
}
type Reference = Dependencies['PositionReference']
type Coordinate = Dependencies['Coordinate']
type PositionSpec = Dependencies['TipPositionDict']
export class TipPosition {
  private point: Coordinate = Object.freeze({x:0,y:0,z:0})
  private reference: Reference = 'well-bottom'
  constructor(data: PositionSpec = {}) {
    if (data.positionReference !== undefined) this.position_reference = data.positionReference
    if (data.offset !== undefined) this.offset = data.offset
  }
  get offset(): Coordinate { return this.point }
  set offset(value: Coordinate | readonly number[]) {
    if (!('x' in value) && value.length !== 3) throw new CommandError('InvalidOffset')
    const [x,y,z] = 'x' in value ? [value.x, value.y, value.z] : value
    this.point = Object.freeze({x:finite(x), y:finite(y), z:finite(z)})
  }
  get position_reference(): Reference { return this.reference }
  set position_reference(value: string) {
    if (value !== 'well-top' && value !== 'well-center' && value !== 'well-bottom' && value !== 'liquid-meniscus')
      throw new CommandError('UnknownPositionReference')
    this.reference = value
  }
  as_shared_data_model() { return { positionReference: this.reference, offset: this.point } }
}
function position(value: TipPosition) {
  if (!(value instanceof TipPosition)) throw new CommandError('InvalidTipPosition')
  return value
}
class Switch {
  private on = false
  get enabled() { return this.on }
  set enabled(value: boolean) { this.on = boolean(value) }
}
export class DelayProperties extends Switch {
  private seconds: number | null = null
  get duration(): number | null { return this.seconds }
  set duration(value: number) { this.seconds = finite(value, 0) }
  as_shared_data_model() { return {enable:this.enabled, params:this.duration == null ? null : {duration:this.duration}} }
}
export class MixProperties extends Switch {
  private count: number | null = null
  private amount: number | null = null
  get repetitions(): number | null { return this.count }
  set repetitions(value: number) {
    if (!Number.isInteger(value)) throw new CommandError('InvalidCount')
    this.count = positive(value)
  }
  get volume(): number | null { return this.amount }
  set volume(value: number) { this.amount = positive(value) }
  as_shared_data_model() {
    const {volume, repetitions} = this
    return {enable:this.enabled, params:volume == null || repetitions == null ? null : {volume, repetitions}}
  }
}
export class TouchTipProperties extends Switch {
  private edge: number | null = null
  private velocity: number | null = null
  private height: number | null = null
  get mm_from_edge(): number | null { return this.edge }
  set mm_from_edge(value: number) { this.edge = finite(value, 0) }
  get speed(): number | null { return this.velocity }
  set speed(value: number) { this.velocity = positive(value) }
  get z_offset(): number | null { return this.height }
  set z_offset(value: number) { this.height = finite(value) }
  as_shared_data_model() {
    const {mm_from_edge:mmFromEdge, z_offset:zOffset, speed} = this
    return {enable:this.enabled, params:mmFromEdge == null || zOffset == null || speed == null
      ? null : {mmFromEdge, zOffset, speed}}
  }
}
export class BlowoutProperties extends Switch {
  private where: Dependencies['BlowoutLocation'] | null = null
  private rate: number | null = null
  private point: TipPosition | null = null
  get blowout_position(): TipPosition | null { return this.point }
  set blowout_position(value: TipPosition | PositionSpec | null) {
    this.point = value == null || value instanceof TipPosition ? value : new TipPosition(value)
  }
  get flow_rate(): number | null { return this.rate }
  set flow_rate(value: number) { this.rate = positive(value) }
  get location(): Dependencies['BlowoutLocation'] | null { return this.where }
  set location(value: string) {
    if (value !== 'source' && value !== 'destination' && value !== 'trash') throw new CommandError('InvalidLocation')
    this.where = value
  }
  as_shared_data_model() {
    const {location, flow_rate:flowRate} = this
    return {enable:this.enabled, params:location == null || flowRate == null ? null :
      {location, flowRate, blowoutPosition:this.point?.as_shared_data_model() ?? null}}
  }
}
export class Submerge {
  private start = new TipPosition()
  readonly delay = new DelayProperties()
  get start_position() { return this.start }
  set start_position(value: TipPosition) { this.start = position(value) }
  as_shared_data_model() { return {startPosition:this.start.as_shared_data_model(), delay:this.delay.as_shared_data_model()} }
}
export class RetractAspirate {
  private end = new TipPosition()
  private readonly gap = new LiquidHandlingPropertyByVolume()
  private readonly touch = new TouchTipProperties()
  readonly delay = new DelayProperties()
  get air_gap_by_volume() { return this.gap }
  get touch_tip() { return this.touch }
  get end_position() { return this.end }
  set end_position(value: TipPosition) { this.end = position(value) }
  as_shared_data_model() {
    return {endPosition:this.end.as_shared_data_model(), airGapByVolume:this.gap.as_list_of_tuples(),
      touchTip:this.touch.as_shared_data_model(), delay:this.delay.as_shared_data_model()}
  }
}
export class RetractDispense extends RetractAspirate {
  private readonly output = new BlowoutProperties()
  get blowout() { return this.output }
  override as_shared_data_model() { return {...super.as_shared_data_model(), blowout:this.output.as_shared_data_model()} }
}
class Properties {
  readonly submerge = new Submerge()
  readonly delay = new DelayProperties()
  readonly flow = new LiquidHandlingPropertyByVolume()
  readonly correction = new LiquidHandlingPropertyByVolume()
  protected base() {
    return {submerge:this.submerge.as_shared_data_model(), delay:this.delay.as_shared_data_model(),
      flowRateByVolume:this.flow.as_list_of_tuples(), correctionByVolume:this.correction.as_list_of_tuples()}
  }
}
export class AspirateProperties extends Properties {
  private at = new TipPosition()
  private wet = false
  private readonly mixing = new MixProperties()
  private readonly lift = new RetractAspirate()
  get aspirate_position() { return this.at }
  set aspirate_position(value: TipPosition) { this.at = position(value) }
  get pre_wet() { return this.wet }
  set pre_wet(value: boolean) { this.wet = boolean(value) }
  get mix() { return this.mixing }
  get retract() { return this.lift }
  as_shared_data_model() {
    return {...this.base(), aspiratePosition:this.at.as_shared_data_model(), preWet:this.wet,
      mix:this.mixing.as_shared_data_model(), retract:this.lift.as_shared_data_model()}
  }
}
class Dispense extends Properties {
  private at = new TipPosition()
  private readonly lift = new RetractDispense()
  get dispense_position() { return this.at }
  set dispense_position(value: TipPosition) { this.at = position(value) }
  get retract() { return this.lift }
  protected output() {
    return {...this.base(), dispensePosition:this.at.as_shared_data_model(), retract:this.lift.as_shared_data_model()}
  }
}
export class SingleDispenseProperties extends Dispense {
  private readonly push = new LiquidHandlingPropertyByVolume()
  private readonly mixing = new MixProperties()
  get push_out_by_volume() { return this.push }
  get mix() { return this.mixing }
  as_shared_data_model() {
    return {...this.output(), pushOutByVolume:this.push.as_list_of_tuples(), mix:this.mixing.as_shared_data_model()}
  }
}
export class MultiDispenseProperties extends Dispense {
  private readonly conditioning = new LiquidHandlingPropertyByVolume()
  private readonly disposal = new LiquidHandlingPropertyByVolume()
  get conditioning_by_volume() { return this.conditioning }
  get disposal_by_volume() { return this.disposal }
  as_shared_data_model() {
    return {...this.output(), conditioningByVolume:this.conditioning.as_list_of_tuples(),
      disposalByVolume:this.disposal.as_list_of_tuples()}
  }
}
export class TransferProperties {
  private readonly input = new AspirateProperties()
  private readonly output = new SingleDispenseProperties()
  private readonly multi: MultiDispenseProperties | null
  constructor(multi: MultiDispenseProperties | null = null) { this.multi = multi }
  get aspirate() { return this.input }
  get dispense() { return this.output }
  get multi_dispense() { return this.multi }
}
type Select = {pipette: string | InstrumentContext; tip_rack: string | Labware}
type Setting = Readonly<Record<string, Readonly<Record<string, TransferProperties>>>>
type ClassOptions = {name:string; display_name:string; by_pipette_setting:Setting}
export class LiquidClass {
  private readonly label: string
  private readonly display: string
  private readonly properties = new Map<string, TransferProperties>()
  constructor({name,display_name,by_pipette_setting}: ClassOptions) {
    if (!name?.trim() || !display_name?.trim()) throw new CommandError('InvalidName')
    this.label = name
    this.display = display_name
    for (const [pipette, entries] of Object.entries(by_pipette_setting))
      for (const [tip_rack, props] of Object.entries(entries)) this.insert({pipette,tip_rack},props)
  }
  get name() { return this.label }
  get display_name() { return this.display }
  static async create_from(options: ClassOptions) { return new LiquidClass(options) }
  create_from(options: ClassOptions) { return LiquidClass.create_from(options) }
  private key({pipette,tip_rack}: Select) {
    const p = typeof pipette === 'string' ? pipette : pipette.name
    const t = typeof tip_rack === 'string' ? tip_rack : tip_rack.uri
    if (!p?.trim() || !t?.trim()) throw new CommandError('InvalidPropertyKey')
    return JSON.stringify([p,t])
  }
  private insert(options: Select, value: TransferProperties) {
    if (!(value instanceof TransferProperties)) throw new CommandError('InvalidProperties')
    this.properties.set(this.key(options),value)
  }
  get_for(options: Select) {
    const result = this.properties.get(this.key(options))
    if (!result) throw new CommandError('KeyError')
    return result
  }
  async update_for(options: Select & {transfer_properties:TransferProperties}) {
    this.insert(options, options.transfer_properties)
  }
}
export class Clearances {
  private input: number
  private output: number
  constructor(aspirate: number, dispense: number) {
    this.input = finite(aspirate)
    this.output = finite(dispense)
  }
  get aspirate() { return this.input }
  set aspirate(value: number) { this.input = finite(value) }
  get dispense() { return this.output }
  set dispense(value: number) { this.output = finite(value) }
}
