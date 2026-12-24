import { base, reservedBy, slots, type Assembly } from '../flex/runtime/assembly.ts'
import { showroomOptions, showroomSeats } from './showroomSeats.ts'

// The same physical rectangle drives the editor camera and CSS.
export function showroomFrame(w: number, h: number) {
  const bottom = w < 690 && h > w
  const panel = bottom ? Math.round(h * .55) : Math.min(420, Math.max(Math.round(w * .4), Math.min(340, Math.round(w * .56))))
  return {
    bottom, panel,
    width: bottom ? w : w - panel,
    height: bottom ? h - panel : h,
  }
}

// Keep the centre of the lens fixed even as the two side panels fade out.
export function sideSpace(w: number, h: number) {
  return w >= 960 && h >= 560 && w >= 1.2 * h ? Math.min(272, Math.round(w * .203)) : 0
}

// Report the user-facing components of each plate. Shared footprints don't add another
// line, while repeated accessories retain all of their individual locations.
export function configurationRows(state: Assembly) {
  const parts = new Map<string, string[]>()
  const seats = showroomSeats(state)
  const keys = Object.keys(seats).sort((a,b) =>
    slots.indexOf(base(a)) - slots.indexOf(base(b)) || a.length - b.length)
  for (const key of keys) {
    const part = seats[key]
    const positions = parts.get(part) ?? []
    positions.push(key)
    parts.set(part, positions)
  }
  return Array.from(parts, ([part, positions]) => ({ part, positions }))
}

// Keep column 4 separate from the adjacent shared fixture. Only '+' denotes
// a vertical seat. Offer one open seat, never an unconnected upper layer.
export function stackLayers(state: Assembly, slot: string, seats = showroomSeats(state)) {
  const root = reservedBy(state,base(slot)) ?? base(slot)
  const layers = [root]
  let key = root
  while (seats[key]) {
    key += '+'
    if (!seats[key] && !showroomOptions(state,key,seats).length) break
    layers.push(key)
  }
  return layers
}
