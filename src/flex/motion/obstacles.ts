import geometry from '../../../data/visual/carry.json' with { type: 'json' }
import hw from '../data/hardware.ts'
import { tips } from '../runtime/assembly.ts'

// Device XYZ in mm, [minimum XYZ, maximum XYZ]. Bounds come from GLB triangles.
export type Box = readonly number[]
const modules: Record<string, { closed: Box[]; open?: Box[] }> = geometry.modules
const shapes: Record<string, { box: Box; contact: number[] | null }> = geometry.shapes
export function carryShape(part: string) {
  return shapes[part === 'covered' || tips.includes(part) ? 'rack' : part]
}
export function shift(box: Box, origin: readonly number[]): number[] {
  return box.map((v, i) => v + origin[i % 3])
}

export function intersectsSweep(
  box: Box,
  start: readonly number[],
  end: readonly number[],
  fixed: Box,
): boolean {
  let enter = 0,
    exit = 1
  const precision = 0.0001
  for (let i = 0; i < 3; i++) {
    const a = fixed[i] - box[i + 3] + precision
    const b = fixed[i + 3] - box[i] - precision
    const p = start[i],
      v = end[i] - p
    if (Math.abs(v) < 1e-9) {
      if (p <= a || p >= b) return false
      continue
    }
    const l = (a - p) / v,
      h = (b - p) / v
    enter = Math.max(enter, Math.min(l, h))
    exit = Math.min(exit, Math.max(l, h))
    if (enter >= exit) return false
  }
  return true
}
