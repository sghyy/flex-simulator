import { wallRings, type Ring } from './walls.ts'

// Source coordinates stay in the original frame (millimetres, Z up). This
// description is independent of a Three.js object, fixture or installed part.
export type PointMm = readonly [number, number, number]
type Data = Record<string, any>
export type Opening = {
  x: number; y: number; width: number; height: number
  round: boolean; bottom: number; rim: number
  rings?: Ring[]
}
export type ShapeProfile = {
  min: PointMm; max: PointMm
  holes: Opening[]
  /** Keep names separate from the reusable mesh key. Rejected openings have no entry. */
  openings: ReadonlyMap<string, Opening>
  key: string
  notes: string[]
}

function overlaps(a: Opening, b: Opening) {
  const dx = Math.abs(a.x - b.x)
  const dy = Math.abs(a.y - b.y)
  if (dx >= (a.width + b.width) / 2 || dy >= (a.height + b.height) / 2) return false
  if (a.round && b.round) return Math.hypot(dx, dy) < (a.width + b.width) / 2
  if (!a.round && !b.round) return true
  const [circle, box] = a.round ? [a, b] : [b, a]
  return Math.hypot(Math.max(0, dx - box.width / 2), Math.max(0, dy - box.height / 2)) < circle.width / 2
}

export function shapeProfile(d: Data, name = ''): ShapeProfile {
  const size = d.dimensions
  const edges = d.extents?.total
  const low = edges?.backLeftBottom, high = edges?.frontRightTop
  const min: PointMm = edges ? [low?.x, high?.y, low?.z] : [0, 0, 0]
  const max: PointMm = edges ? [high?.x, low?.y, high?.z] :
    [size?.xDimension, size?.yDimension, size?.zDimension]
  if (min.some((v, i) => !Number.isFinite(v) || !Number.isFinite(max[i]) || v >= max[i])) {
    throw new Error('Missing dimensions for ' + name)
  }
  const notes: string[] = []
  const holes: Opening[] = []
  const openings = new Map<string, Opening>()
  // Stable key across JSON property order and repeated instances. Instance
  // offsets, parents and visibility never enter the shared mesh cache.
  for (const [id, w] of Object.entries<Data>(d.wells ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    const { x, y, diameter, xDimension, yDimension, depth, z } = w ?? {}
    const kind = w?.shape ?? (diameter != null ? 'circular' : 'rectangular')
    const round = kind === 'circular'
    const width = round ? diameter : xDimension
    const height = round ? diameter : yDimension
    if ((!round && kind !== 'rectangular') || ![x, y, width, height].every(Number.isFinite) ||
        width <= 0 || height <= 0 || x - width / 2 <= min[0] || x + width / 2 >= max[0] ||
        y - height / 2 <= min[1] || y + height / 2 >= max[1] ||
        (depth!=null && (!Number.isFinite(depth) || depth<=0)) || (z!=null && !Number.isFinite(z))) {
      notes.push(id + ': unsupported or out-of-bounds opening')
      continue
    }
    const hasDepth = Number.isFinite(depth) && depth > 0
    const bottom = Number.isFinite(z) ? z : hasDepth ? max[2] - depth : min[2]
    const rim = hasDepth ? bottom + depth : max[2]
    if (!hasDepth) notes.push(id + ': inferred opening depth')
    if (bottom < min[2] - 1e-6 || rim > max[2] + 1e-6 || rim <= bottom) {
      notes.push(id + ': opening height outside bounds')
      continue
    }
    const hole:Opening = { x, y, width, height, round, bottom, rim }
    if (holes.some(other => overlaps(hole, other))) {
      notes.push(id + ': overlapping opening')
      continue
    }
    const idRef=w.geometryDefinitionId
    if (idRef!=null) {
      const shapes=d.innerLabwareGeometry
      const sections=shapes && Object.hasOwn(shapes,idRef) ? shapes[idRef]?.sections : undefined
      hole.rings=wallRings(hole,sections)
      if (!hole.rings) notes.push(id + ': missing or unsupported inner profile, using straight walls')
    }
    holes.push(hole)
    openings.set(id,hole)
  }
  return { min, max, holes, openings, notes, key: JSON.stringify([min, max, holes]) }
}
