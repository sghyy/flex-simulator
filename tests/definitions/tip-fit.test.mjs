import assert from 'node:assert/strict'
import test from 'node:test'
import Ajv from 'ajv/dist/2020.js'
import fit from '../../data/visual/tip-fit.json' with { type: 'json' }
import schema from '../../data/schemas/tip-fit.schema.json' with { type: 'json' }
import hw from '../../data/definitions/hardware.json' with { type: 'json' }
import locations from '../../src/flex/data/spatial.json' with { type: 'json' }
import { tips } from '../../src/flex/runtime/assembly.ts'

test('visual fit registrations cover every selected pipette and tip model', () => {
  const check = new Ajv({ strict: true }).compile(schema)
  assert.ok(check(fit), JSON.stringify(check.errors))
  const broken = structuredClone(fit)
  delete broken.pipettes['flex.pipette.1ch.50ul'].ejectorRestHeightMm
  assert.equal(check(broken), false)
  assert.deepEqual(Object.keys(fit.tips).sort(), [...tips].sort())
  const active = Object.values(hw.definitions).filter((d) => d.kind === 'pipette' && d.status === 'active')
  assert.deepEqual(Object.keys(fit.pipettes).sort(), active.map((d) => d.id).sort())
  const racks = new Map(
    tips.map((k) => {
      const d = locations.definitions[k]
      return ['opentrons/' + d.model + '/' + d.version, k]
    }),
  )
  let pairs = 0
  for (const d of active) {
    const f = fit.pipettes[d.id]
    if (d.channels === 96)
      assert.equal(locations.definitions[f.adapter].model, 'opentrons_flex_96_tiprack_adapter')
    for (const uri of d.compatibleTipRackUris) {
      const k = racks.get(uri)
      assert.ok(k, uri)
      assert.ok(f.visualTipOverlapMm < fit.tips[k].lengthMm)
      pairs++
    }
  }
  assert.equal(pairs, 32)
})
