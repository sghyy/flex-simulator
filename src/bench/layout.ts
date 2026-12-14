// All centres and dimensions are in worktop-local millimetres, +X right, +Z forward.
// A spot ID identifies a place, never the part that currently occupies it.
export type Room = 'lab' | 'show'
export type Area = Readonly<{ x: number; z: number; w: number; h: number }>
export type Spot = Area & Readonly<{ id: string; kind: 'parts' | 'handoff' }>
type Layout = Readonly<{
  parts: Area
  handoff: Area
  wide?: Area
  power?: Area
  cables: Area
  hub: Area
  clearance: Area
  expansion?: Area
  spots: readonly Spot[]
}>

// Offset child centres from their parent so moving a zone moves all of its places.
function within(area: Area, dx: number, dz: number, w: number, h: number): Area {
  return { x: area.x + dx, z: area.z + dz, w, h }
}

function row(area: Area, kind: Spot['kind'], dz: number, offsets: Record<string, number>): Spot[] {
  return Object.entries(offsets).map(([id, dx]) => ({ id, kind, ...within(area, dx, dz, 128, 86) }))
}

function laboratory(): Layout {
  const parts = { x: -1370, z: 57, w: 640, h: 450 }
  const handoff = { x: -797, z: 57, w: 386, h: 450 }
  const cables = { x: 2.5, z: -588, w: 985, h: 176 }
  return {
    parts,
    handoff,
    wide: within(parts, -1, 141, 476, 86),
    power: { x: -1331, z: -452, w: 718, h: 470 },
    cables,
    hub: within(cables, 249.5, 0, 326, 110),
    clearance: { x: 982.5, z: 19, w: 225, h: 502 },
    expansion: { x: 1404, z: 57, w: 550, h: 450 },
    spots: [
      ...row(parts, 'parts', 24, { p1: -175, p2: -1, p3: 173 }),
      ...row(handoff, 'handoff', 75, { a: -83, b: 83 }),
    ],
  }
}

function showroom(): Layout {
  const parts = { x: -667, z: -154, w: 178, h: 264 }
  const handoff = { x: -666, z: 147, w: 176, h: 274 }
  return {
    parts,
    handoff,
    cables: { x: -207, z: -565, w: 438, h: 242 },
    hub: { x: 211, z: -593, w: 354, h: 152 },
    clearance: { x: 725, z: -10.5, w: 98, h: 471 },
    spots: [...row(parts, 'parts', 44, { p1: 0 }), ...row(handoff, 'handoff', 57, { a: 0 })],
  }
}

export const layouts: Readonly<Record<Room, Layout>> = { lab: laboratory(), show: showroom() }

export function spots(room: Room): readonly Spot[] {
  return layouts[room].spots
}

export function spotAt(room: Room, x: number, z: number): Spot | undefined {
  return spots(room).find((spot) => Math.abs(x - spot.x) <= spot.w / 2 && Math.abs(z - spot.z) <= spot.h / 2)
}

// Supply 0..3 belongs to the left column, 4..7 to the right column.
// All eight mounts are stable even when only one brick is visible.
export const shelfHeight = 76
export function supplyPosition(room: Room, supply: number) {
  const row = supply % 4
  const right = supply >= 4
  if (room === 'show') {
    const zone = layouts.show.cables
    return { x: zone.x + (row - 1.5) * 94, z: zone.z, base: right ? shelfHeight : 0 }
  }
  const zone = layouts.lab.power!
  return { x: zone.x + (right ? 242 : -137), z: zone.z - 98 + row * 94, base: 0 }
}
