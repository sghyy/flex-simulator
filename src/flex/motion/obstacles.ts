import geometry from '../../../data/visual/carry.json' with { type: 'json' }
import hw from '../data/hardware.ts'
import { tips } from '../runtime/assembly.ts'
import type { Devices } from '../runtime/devices.ts'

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

export function obstacles(devices: Devices) {
  const result: { slot: string; box: Box }[] = []
  for (const slot of Object.keys(devices.assembly)) {
    if (!/^[A-D][1-4]/.test(slot)) continue
    const device = devices.at(slot)
    if (!device) continue
    const { part, state } = device
    const origin = devices.spatial.worldMm(device)
    const fixture = modules[part]
    if (fixture) {
      const open =
        state.lid_position === 'open' || state.labware_latch_status === 'open' || state.is_lid_on === false
      const boxes = open && fixture.open ? fixture.open : fixture.closed
      const reverse = slot[1] === '3' && ['shaker', 'temperature', 'trash'].includes(part)
      for (const b of boxes) {
        const local = reverse ? [128 - b[3], 86 - b[4], b[2], 128 - b[0], 86 - b[1], b[5]] : b
        result.push({ slot, box: shift(local, origin) })
      }
    } else {
      const shape = carryShape(part)
      if (!shape) continue
      const b = shape.box.slice()
      if (part === 'covered') b[5] = Math.max(b[5], hw.lidMm[2] + shapes.lid.box[5])
      if (tips.includes(part)) b[5] = Math.max(b[5], hw.seatsMm[0][2])
      result.push({ slot, box: shift(b, origin) })
    }
  }
  return result
}

// Clip a segment against the expanded obstacle. Testing the whole segment
// keeps slow motion and skipped frames equivalent. Face contact is allowed.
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
