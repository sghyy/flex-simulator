import metadata from '../data/objects.json' with { type: 'json' }
import { CommandError } from '../engine/errors.ts'
import { finite } from '../api/values.ts'
import type { Well } from './spatial.ts'

export class Point {
  readonly x: number
  readonly y: number
  readonly z: number
  constructor(x = 0, y = 0, z = 0) {
    this.x = finite(x)
    this.y = finite(y)
    this.z = finite(z)
    Object.freeze(this)
  }
}

export type MeniscusTarget = 'start' | 'end' | 'dynamic'

/** An immutable snapshot. A meniscus reference contains only a relative
 * offset. No measured height or physical sensor value is inferred. */
export class Location {
  readonly point: Point
  readonly labware: Well | string
  readonly _meniscus_tracking?: MeniscusTarget
  constructor(point: Point, labware: Well | string, target?: MeniscusTarget) {
    this.point = new Point(point.x, point.y, point.z)
    this.labware = labware
    this._meniscus_tracking = target
    Object.freeze(this)
  }
  move({ x, y, z }: Point): Location {
    const p = this.point
    return new Location(new Point(p.x + x, p.y + y, p.z + z), this.labware, this._meniscus_tracking)
  }
}

export type LabwareParameters2 = Readonly<{
  loadName: string
  format: string
  isTiprack: boolean
  isMagneticModuleCompatible: boolean
  quirks?: readonly string[]
  magneticModuleEngageHeight?: number
  tipLength?: number
  tipOverlap?: number
  isDeckSlotCompatible?: boolean
}>
type Shape = Readonly<{
  diameter?: number
  xDimension?: number
  yDimension?: number
  totalLiquidVolume: number
}>
type Metadata = Readonly<{
  namespace: string
  displayName: string
  lid: boolean
  adapter: boolean
  parameters: LabwareParameters2
  stackingOffsetZ?: number
  shapes: readonly Shape[]
  shapeByWell?: readonly number[]
}>
const definitions: Readonly<Record<string, Metadata>> = metadata.definitions
for (const row of Object.values(definitions)) {
  if (row.parameters.quirks) Object.freeze(row.parameters.quirks)
  Object.freeze(row.parameters)
  for (const shape of row.shapes) Object.freeze(shape)
  if (row.shapeByWell) Object.freeze(row.shapeByWell)
  Object.freeze(row.shapes)
  Object.freeze(row)
}
export function description(key: string) {
  const entry = definitions[key]
  if (!Object.hasOwn(definitions, key)) throw new CommandError('MissingLabwareDefinition', 'Display-only model ' + key)
  return entry
}

export type Selection = { args?: readonly (number | string)[] }
export function select<T>(
  values: readonly T[],
  byName: () => Readonly<Record<string, T>>,
  { args }: Selection,
): readonly T[] {
  if (args === undefined) return values
  if (!Array.isArray(args) || args.some(x => typeof x !== typeof args[0]))
    throw new CommandError('TypeError', 'Expected indices or names of a single type')
  if (!args.length) return values
  const names = typeof args[0] === 'string' ? byName() : null
  return Object.freeze(args.map(key => {
    if (names && Object.hasOwn(names, key)) return names[key]
    if (typeof key !== 'string' && !Number.isInteger(key)) throw new CommandError('TypeError')
    const result = names ? undefined : values.at(key)
    if (!result) throw new CommandError(names ? 'KeyError' : 'IndexError', 'Unknown index ' + String(key))
    return result
  }))
}

export function grouped(wells: readonly Well[], axis: 'row' | 'column') {
  const map = new Map<string, Well[]>()
  for (const well of wells) {
    const match = /^([A-Z]+)(\d+)$/.exec(well.well_name)
    if (!match) throw new CommandError('InvalidWellName')
    const key = match[axis === 'row' ? 1 : 2]
    const group = map.get(key) ?? []
    group.push(well)
    map.set(key, group)
  }
  const arrays = [...map].map(([key, values]) => [key, Object.freeze(values)] as const)
  return {
    byName: Object.freeze(Object.fromEntries(arrays)),
    values: Object.freeze(arrays.map(([, values]) => values)),
  }
}
