import library from '../data/labwareLibrary.json' with { type: 'json' }
import spatial from '../data/spatial.json' with { type: 'json' }
import type { ShapeProfile } from './shape.ts'

type XYZ = [number, number, number]
type Entry = {
  version: number
  prior: number[]
  category: string
  size: XYZ
  base: [file: string, ...XYZ]
  inserts: [slot: string, file: string, ...XYZ][]
  sections: [z: number, depth: number, diameterOrWidth: number, height?: number][]
  wells: [name: string, x: number, y: number, section: number][]
}

/** Each offset is relative to the assembly root, in definition mm (Z up).
 * Keep the GLB's own transform. Its vertices already use metres and Y up. */
type Mount = { file: string; asset: string; at: XYZ }
export type LabwareModel = {
  id: string
  version: number
  category: string
  base: Mount
  inserts: (Mount & { slot: string })[]
  files: string[]
}

const entries = new Map(Object.entries(library.models as unknown as Record<string, Entry>))
const assets = new Map(Object.entries(library.files))
const partKeys = new Map(Object.entries(spatial.definitions).map(([key, def]) => [def.model, key]))
const models = new Map<string, LabwareModel>()

/** Material identity of a standalone asset, including files shared by several kits. */
export function labwareAsset(file: string) {
  return assets.get(file)
}

function mount(file: string, ...at: XYZ): Mount {
  const asset = labwareAsset(file)
  if (!asset) throw new Error('Missing labware asset: ' + file)
  return { file, asset, at }
}

for (const [id, entry] of entries) {
  const base = mount(...entry.base)
  const inserts = entry.inserts.map(([slot, ...part]) => ({ slot, ...mount(...part) }))
  const files = [...new Set([base.file, ...inserts.map(part => part.file)])]
  const model = { id, version: entry.version, category: entry.category, base, inserts, files }
  models.set(id, model)
  const key = partKeys.get(id)
  if (key) models.set(key, model)
}

/** Accept a saved part key or a canonical load name. No GLB is fetched here. */
export function labwareModel(part: string) {
  return models.get(part)
}

/** Match appearance only. Keep the file's original instance and liquid data.
 * Historical versions are listed only when the source apertures match exactly. */
export function matchingLabware(name: string, d: Record<string, any>, shape: ShapeProfile) {
  const ref = entries.get(name)
  if (!ref || d.extents || shape.min.some(n => n !== 0) ||
      ref.size.some((value, i) => Math.abs(shape.max[i] - value) > 1e-6) ||
      (d.parameters?.loadName != null && d.parameters.loadName !== name)) return
  const part = partKeys.get(name) ?? name
  const tip = ref.category === 'tipRack'
  // Older visual rack snapshots intentionally omit the entire definition
  // except for the rack flag and envelope. Never ignore supplied wells.
  if (tip && d.parameters?.isTiprack === true && d.wells == null &&
      d.namespace == null && d.version == null) return part
  if (d.namespace !== 'opentrons' || (d.version !== ref.version && !ref.prior.includes(d.version)) ||
      !!d.parameters?.isTiprack !== tip || Object.keys(d.wells ?? {}).length !== ref.wells.length) return
  for (const [id, x, y, section] of ref.wells) {
    const well = d.wells[id]
    const [z, depth, width, height] = ref.sections[section]
    if (!well || well.x !== x || well.y !== y || well.z !== z || well.depth !== depth) return
    if (height == null) {
      if (well.shape !== 'circular' || well.diameter !== width ||
          well.xDimension !== undefined || well.yDimension !== undefined) return
    } else if (well.shape !== 'rectangular' || well.xDimension !== width ||
        well.yDimension !== height || well.diameter !== undefined) return
  }
  return part
}
