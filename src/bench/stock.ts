import { appearanceId, type AppearanceId } from '../appearance/catalog.ts'
import {
  change,
  create,
  deck,
  branch,
  options,
  reservedBy,
  serialize,
  type Assembly,
  type Instance,
} from '../flex/runtime/assembly.ts'
import { spots, type Room, type Spot } from './layout.ts'

export const catalogue = [
  'rack',
  'covered',
  'plain-1000ul',
  'filter-50ul',
  'nest_96_wellplate_2ml_deep',
  'nest_96_wellplate_200ul_flat',
  'corning_384_wellplate_112ul_flat',
  'nest_12_reservoir_15ml',
] as const
const supported = (part: string) => catalogue.some((p) => p === part)

// Pinned objects stay at their named place. The other records are an ordered
// hand-off list. Their order is independent of the room and its capacity.
export type Entry = Readonly<{ item: Instance; pin?: string; number?: number }>
export type Stock = readonly Entry[]
export type Snapshot = { state: Assembly; stock: Stock; appearance?: AppearanceId }
export type Placement = { spot: Spot; entry: Entry }
export type StockCommand =
  | { kind: 'supply'; part: string; spot: string }
  | { kind: 'return'; id: string }
  | { kind: 'first'; id: string }
  | { kind: 'take'; id: string; slot: string }
  | { kind: 'retrieve'; slot: string; spot: string }
  | { kind: 'sample' }

export function project(stock: Stock, room: Room) {
  const layout = spots(room)
  const pinned = new Map(stock.filter((e) => e.pin).map((e) => [e.pin, e]))
  const queue = stock.filter((e) => !e.pin)
  let cursor = 0
  const placed: Placement[] = []
  for (const spot of layout) {
    const entry = pinned.get(spot.id) ?? (spot.kind === 'handoff' ? queue[cursor++] : undefined)
    if (entry) placed.push({ spot, entry })
  }
  const shown = new Set(placed.map(({ entry }) => entry.item.id))
  return { placed, hidden: stock.filter((e) => !shown.has(e.item.id)) }
}

export function destinations(state: Assembly, part: string) {
  return deck.flatMap((base) => {
    let k = base
    while (state[k]) k += '+'
    return !reservedBy(state, k) && options(k, state).includes(part) ? [k] : []
  })
}
export function removable(state: Assembly) {
  return Object.keys(state)
    .filter((k) => supported(state[k]!.part) && branch(state, k).length === 1)
    .sort()
}

export function sample(): Snapshot {
  let state = change({}, { kind: 'preset', name: 'optics' })
  for (const [slot, part] of Object.entries({
    B1: 'shaker',
    'B1+': 'opentrons_96_flat_bottom_adapter',
    A2: 'filter-200ul',
    'B1++': 'nest_96_wellplate_200ul_flat',
    C2: null,
    C1: 'nest_96_wellplate_200ul_flat',
    'D1+': 'opentrons_96_well_aluminum_block',
    'D1++': 'opentrons_96_wellplate_200ul_pcr_full_skirt',
  }))
    state = change(state, { kind: 'set', slot, part })
  const pins = ['covered', 'filter-50ul', 'nest_12_reservoir_15ml']
  const sequence = [catalogue[4], catalogue[6], catalogue[2], catalogue[5], catalogue[7]]
  const stock: Stock = [
    ...pins.map((part, i) => ({ item: create(part), pin: 'p' + (i + 1) })),
    ...Array.from({ length: 20 }, (_, i) => ({ item: create(sequence[i % sequence.length]), number: i + 1 })),
  ]
  return { state, stock }
}

export function transact({ state, stock }: Snapshot, room: Room, command: StockCommand): Snapshot {
  if (command.kind === 'sample') return sample()
  const { placed } = project(stock, room)
  if (command.kind === 'supply' || command.kind === 'retrieve') {
    const pin = command.spot
    if (!spots(room).some((p) => p.id === pin) || placed.some((p) => p.spot.id === pin))
      throw new Error('桌面位置不可用')
    if (command.kind === 'supply') {
      if (!supported(command.part)) throw new Error('该位置与所选部件不兼容')
      return { state, stock: [...stock, { item: create(command.part), pin }] }
    }
    const { slot } = command
    if (!removable(state).includes(slot)) throw new Error('无法取回该部件')
    const item = state[slot]!
    return { state: change(state, { kind: 'set', slot, part: null }), stock: [...stock, { item, pin }] }
  }
  const entry = stock.find((e) => e.item.id === command.id)
  if (!entry) throw new Error('桌面位置不可用')
  const rest = stock.filter((e) => e !== entry)
  if (command.kind === 'first') {
    if (entry.pin) throw new Error('固定物件无法插队')
    return { state, stock: [entry, ...rest] }
  }
  if (!placed.some((p) => p.entry === entry)) throw new Error('请先将物件放到台面')
  if (command.kind === 'return') {
    if (!entry.pin) throw new Error('交接物件不能退回部件库')
    return { state, stock: rest }
  }
  if (!destinations(state, entry.item.part).includes(command.slot)) throw new Error('该位置与所选部件不兼容')
  return { state: change(state, { kind: 'install', slot: command.slot, item: entry.item }), stock: rest }
}

// Keep the original layout schema for empty workbenches. Persist the order
// and pin assignments, never camera coordinates or the currently visible subset.
export function saveSnapshot({ state, stock, appearance }: Snapshot) {
  const original = serialize(state)
  const id = appearanceId(appearance)
  if (!stock.length && id === 'flex') return original
  return JSON.stringify({
    ...JSON.parse(original),
    appearance: id === 'flex' ? undefined : { id },
    bench: !stock.length ? undefined : { version: 1, entries: stock.map((e) => ({ part: e.item.part, pin: e.pin, number: e.number })) },
  })
}
export function restoreSnapshot(value: string): Snapshot {
  const state = change({}, { kind: 'restore', value })
  const { bench, appearance } = JSON.parse(value)
  const id = appearanceId(appearance?.id)
  const finish = id === 'flex' ? {} : { appearance: id }
  if (bench === undefined) return { ...finish, state, stock: [] }
  const invalid = () => {
    throw new Error('配置文件无效')
  }
  if (bench?.version !== 1 || !Array.isArray(bench.entries)) return invalid()
  const pins = new Set<string>(),
    numbers = new Set<number>()
  const places = new Set([...spots('show'), ...spots('lab')].map((p) => p.id))
  const stock: Entry[] = []
  for (const row of bench.entries) {
    if (!row || !supported(row.part)) return invalid()
    if (row.pin !== undefined) {
      if (!places.has(row.pin) || pins.has(row.pin) || row.number !== undefined) return invalid()
      pins.add(row.pin)
      stock.push({ item: create(row.part), pin: row.pin })
    } else {
      if (!Number.isSafeInteger(row.number) || row.number < 1 || numbers.has(row.number)) return invalid()
      numbers.add(row.number)
      stock.push({ item: create(row.part), number: row.number })
    }
  }
  return { ...finish, state, stock }
}
