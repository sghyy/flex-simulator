import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { reviewAssembly, reviewSequence } from '../src/ui/motionReview.ts'

test('live review exercises the public session and leaves every payload at its original mount', async () => {
  const flex = new Flex(reviewAssembly())
  const initial = flex.assembly
  const { session, stages } = await reviewSequence(flex)
  assert.equal(stages.length, 12)
  for (const [, , action] of stages) await action()
  await session.finish()
  assert.equal(session.status, 'completed')
  assert.ok(session.history.every((row) => row.status === 'succeeded'))
  assert.deepEqual(flex.assembly, initial)
  assert.equal(flex.engine.railLights, true)
  assert.equal(flex.pipettes.left.has_tip, false)
  assert.equal(flex.engine.devices.at('C1').state.shakeSpeedRpm, 0)
  assert.equal(flex.engine.devices.at('B3').state.is_lid_on, false)
})
