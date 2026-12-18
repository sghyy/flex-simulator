import layout from '../../../data/assembly/fixtures.json' with { type: 'json' }
import catalog from '../../../data/definitions/hardware.json' with { type: 'json' }
import metadata from '../data/objects.json' with { type: 'json' }
import { CommandError } from '../engine/errors.ts'
import { fixtures, support, type Assembly } from '../runtime/assembly.ts'
import type { Device, Devices } from '../runtime/devices.ts'
import { Location, Point, type Labware, type PointMm } from '../runtime/spatial.ts'

export type DeckLocation = number | string
export type DeckItem = Labware | Device
export type SlotDefV3 = Readonly<{
  id: string
  position: PointMm
  boundingBox: Readonly<{ xDimension: number; yDimension: number; zDimension: number }>
  displayName: string
  compatibleModuleTypes: readonly string[]
  features: Readonly<Record<string, string>>
  orientation: null
}>
export type CalibrationPosition = Readonly<{ id: string; displayName: string; position: PointMm }>

const slots: readonly SlotDefV3[] = Object.freeze(metadata.slots.map(slot => Object.freeze({
  ...slot,
  position: Object.freeze(slot.position) as PointMm,
  features: Object.freeze(slot.features),
  boundingBox: Object.freeze(slot.boundingBox),
  compatibleModuleTypes: Object.freeze(slot.compatibleModuleTypes),
})))
const byName = new Map(slots.map(slot => [slot.id, slot]))
const calibration: readonly CalibrationPosition[] = Object.freeze(metadata.calibration)
const heights: Readonly<Record<string, { heightMm: number | null }>> = layout.byId
const definitions: Readonly<Record<string, { kind: string; upstreamLabwareOffsetMm?: number[] }>> =
  catalog.definitions

// Accept numeric OT-2 aliases for the 12 ordinary slots. Only the explicit
// Flex names are valid for the four staging slots.
export function slotName(key: DeckLocation) {
  if (typeof key !== 'string' && typeof key !== 'number') throw new CommandError('KeyError')
  const id = String(key).toUpperCase()
  if (/^(?:[1-9]|1[0-2])$/.test(id)) return slots[Number(id) - 1].id
  if (!byName.has(id)) throw new CommandError('KeyError', 'Unknown deck slot ' + id)
  return id
}

// A shared fixture occupies the physical slot in the assembly tree.
// Its ordinary deck surface still belongs to the public column-3 address.
export function labwareSlot(assembly: Assembly, id: string) {
  return /^[A-D]3$/.test(id) && support(assembly, id + '+') === 'deck' ? id + '+' : id
}

// A live view. Occupants are re-read for every lookup; the definition order
// is stable even when no staging plates are installed.
export class Deck implements Iterable<string> {
  readonly #tree: Devices
  readonly #resolve: (item: DeckItem) => DeckItem | null
  constructor(tree: Devices, resolve: (item: DeckItem) => DeckItem | null = item => item) {
    this.#tree = tree
    this.#resolve = resolve
    Object.freeze(this)
  }
  get slots() {
    return slots
  }
  get calibration_positions() {
    return calibration
  }
  __len__() {
    return slots.length
  }
  __iter__() {
    return byName.keys()
  }
  [Symbol.iterator]() {
    return this.__iter__()
  }
  __getitem__({ key }: { key: DeckLocation }) {
    const id = slotName(key)
    const current = this.#tree.deck[id]
    // The fourth column can carry labware, but its fixture is anchored in column three.
    const ware = this.#tree.spatial.labware(labwareSlot(this.#tree.assembly, id))
    if (ware) {
      const bound = this.#resolve(ware)
      if (bound) return bound
    }
    return current.module && !id.endsWith('4') ? this.#resolve(current.module) : null
  }
  left_of({ slot }: { slot: DeckLocation }) {
    const [row, col] = slotName(slot)
    return col === '1' ? null : this.__getitem__({ key: row + (Number(col) - 1) })
  }
  right_of({ slot }: { slot: DeckLocation }) {
    const [row, col] = slotName(slot)
    // motion_planning/adjacent_slots_getters.py deliberately ends at column 3.
    return Number(col) >= 3 ? null : this.__getitem__({ key: row + (Number(col) + 1) })
  }
  get_slot_definition({ slot }: { slot: DeckLocation }) {
    return byName.get(slotName(slot))!
  }
  position_for({ slot }: { slot: DeckLocation }) {
    const { id, position } = this.get_slot_definition({ slot })
    return new Location(new Point(...position), id)
  }
  get_slot_center({ slot }: { slot: DeckLocation }) {
    const { position: [x, y, z], boundingBox } = this.get_slot_definition({ slot })
    return new Point(x + boundingBox.xDimension / 2, y + boundingBox.yDimension / 2, z)
  }
  get highest_z() {
    let top = 0
    for (const entry of Object.values(this.#tree.assembly)) {
      const f = entry && fixtures[entry.part]
      if (f) top = Math.max(top, heights[f.id]?.heightMm ?? 0)
    }
    for (const item of this.#tree.all) {
      const ware = this.#tree.spatial.labware(item)
      if (ware) {
        if (this.#resolve(ware)) top = Math.max(top, ware.highest_z)
        continue
      }
      const definition = item.definition
      if (definition?.kind !== 'module' || !this.#resolve(item)) continue
      // protocol_engine/state/modules.py get_module_highest_z. The lid's
      // swept volume is not part of this static display value.
      const dims = definition.dimensionsMm
      const base = definitions[definition.id].upstreamLabwareOffsetMm
      const seat = fixtures[item.part]?.areas[0]
      if (base && seat && dims && 'bareOverallHeight' in dims)
        top = Math.max(top, seat[2] + dims.bareOverallHeight - base[2])
    }
    return top
  }
}
