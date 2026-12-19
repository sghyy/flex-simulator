import { base, hardware } from '../runtime/assembly.ts'
import { recordingData } from './source.ts'
import type { Recording } from './timeline.ts'
import type { HardwareRow } from './requirements.ts'

type Data = Record<string, any>
type Value = string | number | boolean
export type RecordedParameter = Readonly<{
  name: string
  type?: string
  value?: Value
  default?: Value
  suffix?: string
  min?: number
  max?: number
  choices: readonly { name: string; value: Value }[]
}>
type Thumbnail = Readonly<{
  name: string
  rows: number
  cols: number
  kind: 'tips' | 'wells' | 'lid' | 'solid'
}>
type Supply = Thumbnail & Readonly<{ quantity: number; standard: boolean; lid?: string }>
type Swatch = Readonly<{ name: string; color: string; description?: string; mixed?: boolean }>
type WellLabel = Swatch & Readonly<{ id?: string; volume?: number }>
export type WellGlyph = Readonly<{
  well: string
  x: number
  y: number
  width: number
  height: number
  round: boolean
  fill?: WellLabel
}>
export type DeckItem = Thumbnail & Readonly<{
  id: string
  slot: string
  depth: number
  stack: string
  width: number
  height: number
  openings: readonly WellGlyph[]
}>
export type DeckSnapshot = Readonly<{
  fixtures: readonly HardwareRow[]
  items: readonly DeckItem[]
}>
export type ProtocolDetails = Readonly<{
  parameters: readonly RecordedParameter[]
  labware: readonly Supply[]
  liquids: readonly Swatch[]
  deck: DeckSnapshot
}>

const text = (s: unknown) => typeof s === 'string' && s.trim() ? s.trim() : undefined
const number = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? n : undefined
const value = (x: unknown) => typeof x === 'boolean' || typeof x === 'string' ? x : number(x)
const records = (xs: unknown): Data[] => Array.isArray(xs) ? xs.filter(x => x && typeof x === 'object') : []

function recordedParameters(data: Data): RecordedParameter[] {
  return records(data.runTimeParameters).map(p => ({
    name: text(p.displayName) ?? text(p.variableName) ?? '—',
    type: text(p.type),
    // Missing and false/0 are distinct. Never infer a selected value from a default.
    value: p.type === 'csv_file' ? text(p.file?.name)?.split(/[\\/]/).pop() : value(p.value),
    default: p.type === 'csv_file' ? undefined : value(p.default),
    suffix: text(p.suffix), min: number(p.min), max: number(p.max),
    choices: records(p.choices).flatMap(choice => {
      const v = value(choice.value), name = text(choice.displayName)
      return v !== undefined && name ? [{ value: v, name }] : []
    }),
  })).sort((a, b) => Number(b.type === 'csv_file') - Number(a.type === 'csv_file'))
}

function thumbnail(d: Data, fallback?: string): Thumbnail {
  const name = text(d.metadata?.displayName) ?? text(d.parameters?.loadName) ?? text(fallback) ?? '—'
  const ordering = Array.isArray(d.ordering) ? d.ordering : []
  const cols = ordering.length, rows = Array.isArray(ordering[0]) ? ordering[0].length : 0
  const kind = d.parameters?.isTiprack ? 'tips' : d.metadata?.displayCategory === 'lid' ? 'lid'
    : rows && cols ? 'wells' : 'solid'
  return { name, cols, rows, kind }
}

/** The same projection drives the setup diagram and a paused hand-off. Never
 * use the final locations at the top level of an analysis for either view. */
export function deckSnapshot(movie: Recording, ms?: number,
  declared?: ReadonlyMap<string, ReadonlyMap<string, WellLabel>>): DeckSnapshot {
  const { layout } = movie
  const fixtures = Object.entries(layout.assembly).flatMap(([slot, item]) =>
    item && hardware.includes(item.part) ? [{ slot, part: item.part }] : [])
  const objects = ms === undefined ? layout.initial : movie.motion.sample(ms).objects
  const current = ms === undefined ? undefined : movie.liquidAt(ms).wells
  const items = [...objects].flatMap(([id, at]) => {
    const ware = layout.wares.get(id)
    if (!ware || ware.anchorOnly) return []
    let root = at, stack = id, depth = 0
    while (root.parentId && objects.has(root.parentId)) {
      stack = root.parentId
      root = objects.get(stack)!
      depth++
    }
    // Tower inventory is hidden at the shuttle's anchor. It does not occupy
    // the shuttle or a second off-deck storage place.
    const owner = root.parentId && layout.modules.get(root.parentId)
    const stored = owner && layout.assembly[owner]?.part.startsWith('stacker')
    const slot = root.held ? 'extension' : at.offDeck ? (stored ? owner + ':tower' : 'offDeck') : at.slot && base(at.slot)
    if (!slot) return []
    // Project the same validated openings used by the mesh, including irregular
    // labware and non-zero origins. Coordinates here are local, top-left down.
    const { min, max, profile } = ware
    const openings = Array.from(profile?.openings ?? [], ([well, hole]): WellGlyph => {
      const fluid = current?.get(id)?.get(well)
      const fill = fluid && !fluid.estimated && fluid.volume > 0
        ? { name: '', color: fluid.color, volume: fluid.volume } : declared?.get(id)?.get(well)
      return { well, x: hole.x - min[0], y: max[1] - hole.y, width: hole.width,
        height: hole.height, round: hole.round, fill }
    })
    return [{ ...thumbnail(ware.definition, ware.name), id, slot, stack, depth,
      width: max[0] - min[0], height: max[1] - min[1], openings }]
  }).sort((a, b) => a.slot.localeCompare(b.slot) || a.depth - b.depth)
  return { fixtures, items }
}

const uri = (d: Data) => [text(d.namespace), text(d.parameters?.loadName) ?? text(d.metadata?.displayName), d.version].join('/')
const pair = (primary: string, lid?: string) => JSON.stringify([primary, lid])

// Mirror ODD getRequiredLabwareDetailsFromLoadCommands. Actual inventory
// includes later arrivals. Lid stacks have a virtual root and N real lids.
function supplies(movie: Recording): Supply[] {
  const inventory = new Map<string, Supply>()
  const stored = new Set<string>(), lids = new Map<string, Data>()
  const loads = movie.cues.flatMap(cue => cue.issue ? [] : [cue.command])
  for (const { commandType, params: p, result: r } of loads) {
    if (commandType === 'loadLid' && p.location?.labwareId && r.definition)
      lids.set(p.location.labwareId, r.definition)
    if (commandType === 'flexStacker/setStoredLabware') for (const group of records(r.storedLabware))
      for (const id of [group.primaryLabwareId, group.adapterLabwareId, group.lidLabwareId]) if (id) stored.add(id)
  }
  function add(d: Data | undefined, count: number, lid?: Data, fallback?: string) {
    if (!d || d.parameters?.format === 'trash' || !Number.isInteger(count) || count <= 0) return
    const key = pair(uri(d), lid && uri(lid))
    const quantity = (inventory.get(key)?.quantity ?? 0) + count
    inventory.set(key, { ...thumbnail(d, fallback), quantity, standard: d.namespace === 'opentrons',
      lid: lid && thumbnail(lid).name })
  }
  for (const { commandType, params: p, result: r } of loads) {
    if (commandType === 'loadLabware') {
      const id = r.labwareId ?? p.labwareId
      if (!stored.has(id)) add(r.definition ?? movie.layout.wares.get(id)?.definition, 1, lids.get(id), p.loadName)
    } else if (commandType === 'loadLidStack') add(r.definition, r.labwareIds?.length)
    else if (commandType === 'flexStacker/setStoredLabware')
      add(r.primaryLabwareDefinition, r.count ?? r.storedLabware?.length, r.lidLabwareDefinition)
  }
  for (const { commandType, result: r } of loads) {
    if (commandType !== 'flexStacker/fill') continue
    const key = pair(r.primaryLabwareURI, r.lidLabwareURI)
    const existing = inventory.get(key)
    if (existing && Number.isInteger(r.count) && r.count > 0)
      inventory.set(key, { ...existing, quantity: existing.quantity + r.count })
  }
  return [...inventory.values()]
}

const palette = ['#b925ff', '#ffd600', '#9dffd8', '#ff9900', '#50d5ff', '#ff80f5', '#7eff42', '#ff4f4f']
function liquidLabels(movie: Recording, data: Data) {
  const definitions = new Map<string, Swatch>(), loaded = new Set<string>()
  records(data.liquids).forEach((item, i) => {
    const name = text(item.displayName), color = text(item.displayColor)
    if (name && item.id != null) definitions.set(item.id, { name, description: text(item.description),
      color: color && /^#[a-fA-F0-9]{6}$/.test(color) ? color : palette[i % palette.length] })
  })
  const wells = new Map<string, Map<string, Map<string, number | undefined>>>()
  for (const { command, issue } of movie.cues) {
    if (issue || command.commandType !== 'loadLiquid') continue
    const { liquidId, labwareId, volumeByWell } = command.params
    if (!definitions.has(liquidId)) continue
    loaded.add(liquidId)
    if (!wells.has(labwareId)) wells.set(labwareId, new Map())
    const plate = wells.get(labwareId)!
    for (const [well, amount] of Object.entries(volumeByWell ?? {})) {
      if (!plate.has(well)) plate.set(well, new Map())
      plate.get(well)!.set(liquidId, number(amount))
    }
  }
  const labels = [...loaded].map(id => definitions.get(id)!)
  const mixtures = new Set<string>()
  const fills = new Map<string, Map<string, WellLabel>>()
  for (const [id, plate] of wells) {
    const colors = new Map<string, WellLabel>()
    fills.set(id, colors)
    for (const [well, amounts] of plate) {
      const sorted = [...amounts.keys()].sort()
      const key = JSON.stringify(sorted)
      const swatch = sorted.length === 1 ? definitions.get(sorted[0])! : {
        name: '', mixed: true, color: '#737578', description: sorted.map(id => definitions.get(id)!.name).join(', '),
      }
      const volume = [...amounts.values()].reduce((a, b) => a === undefined || b === undefined ? undefined : a + b, 0)
      colors.set(well, { ...swatch, id: key, volume })
      if (sorted.length === 1 || mixtures.has(key)) continue
      mixtures.add(key)
      labels.push(swatch)
    }
  }
  return { labels, fills }
}

/** Compact, display-only fields. Neither a new recording nor an editable parameter set. */
export function protocolDetails(movie: Recording, input: unknown): ProtocolDetails {
  const data = recordingData(input)
  const { labels, fills } = liquidLabels(movie, data)
  return { parameters: recordedParameters(data), labware: supplies(movie),
    liquids: labels, deck: deckSnapshot(movie, undefined, fills) }
}
