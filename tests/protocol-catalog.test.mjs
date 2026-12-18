import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkedAnalysis, compareSetup, defaultValues, stageLayout, validValue,
} from '../src/flex/runtime/protocolCatalog.ts'
import { change, usbPort } from '../src/flex/runtime/assembly.ts'
import { source } from './fixtures/protocol.mjs'

test('parameters belong to the supplied catalog entry and defaults respect constraints', () => {
  assert.deepEqual(defaultValues(source), { light: true, duration: 180 })
  const [light, duration] = source.parameters
  assert.equal(validValue(duration, 0), false)
  assert.equal(validValue(duration, Infinity), false)
  assert.equal(validValue(light, 'true'), false)
  assert.equal(validValue({default: 'x', options: [{value:'x'}]}, 'y'), false)
  for (const parameters of [[light, light], [{ ...duration, default: 800 }]])
    assert.throws(() => defaultValues({ ...source, parameters }), /InvalidParameters/)
})

test('only snapshots of explicitly supplied analyses with valid request envelopes can run', () => {
  const raw = source.analyze(defaultValues(source))
  const current = checkedAnalysis(raw)
  const initial = current.steps[0].request.params.on
  raw.steps[0].request.params.on = 'false'
  raw.layout.C1 = ''
  assert.equal(current.steps[0].request.params.on, initial)
  assert.equal(current.layout.C1, 'shaker')
  assert.ok(Object.isFrozen(current.steps[0].request.params))
  assert.throws(() => checkedAnalysis(raw), { name: 'InvalidCommand' })
  assert.throws(() => checkedAnalysis({ ...raw, steps: [] }), /InvalidAnalysis/)
})
test('stage complete assembly as one validated draft, retain existing matching identities and USB', () => {
  const layout = { C1: 'shaker', A3: 'temperature' }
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
