import spatial from '../data/spatial.json' with { type: 'json' }
import metadata from '../data/objects.json' with { type: 'json' }
import tips from '../../../data/visual/tip-fit.json' with { type: 'json' }
import type { ShapeProfile } from './shape.ts'

type Data = Record<string, any>
const byName = new Map(Object.entries(spatial.definitions).map(([key, d]) => [d.model, key]))
const records: Record<string, { shapes: Data[] }> = metadata.definitions

// A GLB is an optional visual for a matching shape. A name or bounding box on
// its own is insufficient. The local index has no per-hole shape assignment
// for heterogeneous parts, so those always use the embedded geometry.
export function matchingPart(name: string, d: Data, shape: ShapeProfile) {
  const key = byName.get(name)
  if (!key || d.extents || (d.namespace && d.namespace !== 'opentrons') ||
      (d.parameters?.loadName && d.parameters.loadName !== name)) return
  const ref = spatial.definitions[key as keyof typeof spatial.definitions]
  if (ref.size.some((n, i) => Math.abs(shape.max[i] - n) > 1e-6) ||
      (d.version != null && ref.version !== d.version)) return
  const tip = Object.hasOwn(tips.tips, key)
  // Some existing visual-only rack records omit all wells. Keep the dedicated
  // mesh for this legacy form, but never ignore an explicitly different array.
  if (tip && d.parameters?.isTiprack && d.wells == null && !d.namespace && d.version == null) return key
  if (d.namespace !== 'opentrons' || ref.version !== d.version ||
      !!d.parameters?.isTiprack !== tip || ref.wells.length !== Object.keys(d.wells ?? {}).length) return
  const { shapes } = records[key]
  if (ref.wells.length && shapes.length !== 1) return
  for (const [id, x, y, z, depth] of ref.wells) {
    const w = d.wells[id]
    const section = shapes[0]
    if (!w || w.x !== x || w.y !== y || w.z !== z || w.depth !== depth ||
        w.shape !== section.shape || w.diameter !== section.diameter ||
        w.xDimension !== section.xDimension || w.yDimension !== section.yDimension) return
  }
  return key
}
