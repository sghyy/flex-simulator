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
export type DeckSnapshot = Readonly<{
  fixtures: readonly HardwareRow[]
  items: readonly (Thumbnail & { id: string; slot: string; depth: number })[]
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
export function deckSnapshot(movie: Recording, ms?: number): DeckSnapshot {
  const { layout } = movie
  const fixtures = Object.entries(layout.assembly).flatMap(([slot, item]) =>
    item && hardware.includes(item.part) ? [{ slot, part: item.part }] : [])
  const objects = ms === undefined ? layout.initial : movie.motion.sample(ms).objects
  const items = [...objects].flatMap(([id, at]) => {
    const ware = layout.wares.get(id)
    if (!ware || ware.anchorOnly) return []
    let root = at
    while (root.parentId && objects.has(root.parentId)) root = objects.get(root.parentId)!
    // Tower inventory is hidden at the shuttle's anchor. It does not occupy
    // the shuttle or a second off-deck storage place.
    const owner = root.parentId && layout.modules.get(root.parentId)
    const stored = owner && layout.assembly[owner]?.part.startsWith('stacker')
    const slot = root.held ? 'extension' : at.offDeck ? (stored ? owner + ':tower' : 'offDeck') : at.slot && base(at.slot)
    if (!slot) return []
    return [{ ...thumbnail(ware.definition, ware.name), id, slot, depth: at.slot?.length ?? 0 }]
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
function liquidLabels(movie: Recording, data: Data): Swatch[] {
  const definitions = new Map<string, Swatch>(), loaded = new Set<string>()
  records(data.liquids).forEach((item, i) => {
    const name = text(item.displayName), color = text(item.displayColor)
    if (name && item.id != null) definitions.set(item.id, { name, description: text(item.description),
      color: color && /^#[a-fA-F0-9]{6}$/.test(color) ? color : palette[i % palette.length] })
  })
  const wells = new Map<string, Set<string>>()
  for (const { command, issue } of movie.cues) {
    if (issue || command.commandType !== 'loadLiquid') continue
    const { liquidId, labwareId, volumeByWell } = command.params
    if (!definitions.has(liquidId)) continue
    loaded.add(liquidId)
    for (const well of Object.keys(volumeByWell ?? {})) {
      const key = JSON.stringify([labwareId, well])
      if (!wells.has(key)) wells.set(key, new Set())
      wells.get(key)!.add(liquidId)
    }
  }
  const labels = [...loaded].map(id => definitions.get(id)!)
  const mixtures = new Set<string>()
  for (const ids of wells.values()) {
    if (ids.size < 2) continue
    const sorted = [...ids].sort()
    const key = JSON.stringify(sorted)
    if (mixtures.has(key)) continue
    mixtures.add(key)
    labels.push({ name: '', mixed: true, color: '#737578', description: sorted.map(id => definitions.get(id)!.name).join(', ') })
  }
  return labels
}

/** Compact, display-only fields. Neither a new recording nor an editable parameter set. */
export function protocolDetails(movie: Recording, input: unknown): ProtocolDetails {
  const data = recordingData(input)
  return { parameters: recordedParameters(data), labware: supplies(movie),
    liquids: liquidLabels(movie, data), deck: deckSnapshot(movie) }
}
