import layout from '../../../data/assembly/fixtures.json' with { type: 'json' }
import { fixtures, hardware, rows } from './assembly.ts'

// Resolve the 3/4 pairs through the official addressable areas. These two
// accessories can be specified independently yet share one physical carrier.
const plates: Record<string, { areasBySlot: Record<string, string[]> }> = layout.byId
type Pair = { slot: string; inner: string; outer: string; combined: string }
const pairs: Pair[] = []

for (const row of rows) {
  const slot = row + '3'
  const areas = (part: string) => plates[fixtures[part].id]?.areasBySlot[slot]
  for (const inner of ['magnetic', 'chute', 'chuteCovered']) {
    for (const outer of ['stacker', 'staging']) {
      const inside = areas(inner)
      const outside = areas(outer)
      if (!inside || !outside) continue
      const required = [...inside, ...outside.filter((area) => area !== slot)]
      const matches = hardware.filter((part) => {
        const candidate = areas(part)
        return candidate?.length === required.length && required.every((area) => candidate.includes(area))
      })
      if (matches.length === 1) pairs.push({ slot, inner, outer, combined: matches[0] })
    }
  }
}

export function sharedCarrier(slot: string, inner: string, outer: string) {
  return pairs.find((p) => p.slot === slot && p.inner === inner && p.outer === outer)?.combined
}

export function combineFixture(slot: string, inner: string, outer: string) {
  const part = sharedCarrier(slot, inner, outer)
  if (!part) throw new Error(slot + ' 与 ' + slot[0] + '4 的部件不能组合')
  return part
}

/** A single physical carrier may address one or both displayed positions. */
export function splitFixture(slot: string, part: string): { inner?: string; outer?: string } {
  const pair = pairs.find((p) => p.slot === slot && p.combined === part)
  if (pair) return { inner: pair.inner, outer: pair.outer }
  return pairs.some((p) => p.slot === slot && p.outer === part) ? { outer: part } : { inner: part }
}

/** Playback checks the areas required by a recording, not an exact hardware
 * replacement. For example, the uncovered chute offers both covered areas. */
export function providesFixture(slot: string, current: string, required: string) {
  if (current === required) return true
  if (!fixtures[current] || !fixtures[required]) return false
  if (required.startsWith('vacuum') && required !== 'vacuum') return false
  const available = plates[fixtures[current].id]?.areasBySlot[slot]
  const wanted = plates[fixtures[required].id]?.areasBySlot[slot]
  return !!available && !!wanted?.length && wanted.every((area) => available.includes(area))
}

// Require only the declared half. A separately chosen cover or collar is
// significant even when two variants share some addressable areas.
export function completeFixture(slot: string, current: string, required: string) {
  if (required === 'vacuum' && current.startsWith('vacuum')) return current
  const previous = pairs.find((p) => p.slot === slot && p.combined === current)
  const pair = pairs.find(
    (p) =>
      p.slot === slot &&
      ((p.inner === required && p.outer === (previous?.outer ?? current)) ||
        (p.outer === required && p.inner === (previous?.inner ?? current))),
  )
  return pair?.combined ?? required
}
