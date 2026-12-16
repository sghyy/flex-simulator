import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeDemo,
  parameters,
  validValue,
  defaults,
  stageLayout,
  compareSetup,
  catalog,
} from '../src/flex/runtime/protocolCatalog.ts'
import { change, usbPort } from '../src/flex/runtime/assembly.ts'

test('library metadata and typed offline parameter gates', () => {
  assert.equal(catalog.source.api, '2.21')
  assert.equal(parameters(defaults, true).length, 11)
  assert.equal(validValue('reps', NaN), false)
  for (const [key, value] of [
    ['mag', 'true'],
    ['reps', 0],
    ['reps', 5],
    ['reps', 3.5],
    ['pipette_type', 'forged'],
    ['other', true],
  ]) {
    assert.throws(() => analyzeDemo({ ...defaults, [key]: value }), /InvalidParameters/)
  }
  assert.throws(() => analyzeDemo({ ...defaults, tc: false }), /UnsupportedParameter:tc/)
  assert.throws(
    () => analyzeDemo({ ...defaults, pipette_mount: 'right' }),
    /UnsupportedParameter:pipette_mount/,
  )
})
test('reanalysis changes both visible apparatus and steps without mutating a run', () => {
  const copy = { ...defaults },
    full = analyzeDemo(copy)
  copy.plate_reader = false
  copy.reps = 1
  const short = analyzeDemo(copy)
  assert.equal(full.params.reps, 4)
  assert.equal(full.layout.A3, 'reader')
  assert.equal(short.layout.A3, undefined)
  assert.notEqual(short.analysisId, full.analysisId)
  assert.equal(analyzeDemo({ ...copy }).analysisId, short.analysisId)
  assert.equal(full.steps.filter((s) => s.command.commandType === 'waitForResume').length, 4)
  assert.ok(full.steps.length > 4 * short.steps.length)
  assert.ok(
    short.steps.every((s) => !s.subject?.startsWith('A3') && s.command.commandType !== 'waitForResume'),
  )
  assert.equal(new Set(full.steps.map((s) => s.command.key)).size, full.steps.length)
  assert.ok(full.steps.every((s) => s.key === s.command.key && Object.isFrozen(s.command)))
})
test('stage complete assembly as one validated draft, retain existing matching identities and USB', () => {
  const { layout } = analyzeDemo(defaults)
  const old = change({}, { kind: 'set', slot: 'C1', part: 'shaker' })
  const next = stageLayout(layout, old)
  assert.equal(usbPort(next, 'C1'), usbPort(old, 'C1'))
  assert.equal(next.C1.id, old.C1.id)
  assert.equal(old.B1, undefined)
  assert.ok(compareSetup(layout, next, true).every((row) => row.match))
  assert.equal(
    compareSetup({ ...layout, A3: undefined }, next, false).find((r) => r.slot === 'A3').match,
    false,
  )
})
