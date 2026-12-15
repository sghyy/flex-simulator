import assert from 'node:assert/strict'
import { test } from 'node:test'
import { change, options, localMm } from '../src/flex/runtime/assembly.ts'
import groups from './reference/legacy-pairs.json' with { type: 'json' }

// Frozen independently from SGHY-IVD/lab-twin-studio@8b5ae874f5c72e0be2207954cb5175b6154c7fa9
// device-data/mount-rules/flex.labware.mount-rules.json
// SHA-256 7e1e78178d28d91e6935defab210fff8f03d9e925247c299fd5453d1179aaeb2
// Per original rule, add the deck fixture's addressable-area position or
// the support mount's local pose to its child offset (device mm, Z up).
// Keep each original carrier separate even where the display catalog
// shares one "deck" or "staging" key. No external checkout at test time.
test('Legacy mounting rules retain all 169 placements and local coordinates', () => {
  const counts = { rack: 0, ware: 0 }
  const seen = new Set()
  for (const { setup, seat, placementsMm } of groups) {
    let parent = {}
    for (const [slot, part] of Object.entries(setup))
      parent = change(parent, { kind: 'set', slot, part })
    const allowed = options(seat, parent)
    for (const [part, expected] of Object.entries(placementsMm)) {
      const label = JSON.stringify([setup, seat, part])
      assert.ok(!seen.has(label), 'Duplicate fixture ' + label)
      seen.add(label)
      assert.ok(allowed.includes(part), label)
      const installed = change(parent, { kind: 'set', slot: seat, part })
      const xyz = localMm(installed, seat)
      assert.equal(xyz.length, 3)
      assert.ok(xyz.every((v, i) => Math.abs(v - expected[i]) < 1e-5), label + ' got ' + xyz + ' expected ' + expected)
      counts[/^(?:lid|adapter|(?:plain|filter)-\d+ul)$/.test(part) ? 'rack' : 'ware']++
    }
  }
  assert.deepEqual(counts, { rack: 66, ware: 103 })
})
