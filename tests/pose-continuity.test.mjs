import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { home, travel } from '../src/flex/motion/gantry.ts'
import { change } from '../src/flex/runtime/assembly.ts'

const offset = { ...home, x: -90, y: -140, left: -12 }
const testMachine = () => new Flex(change({}, { kind: 'set', slot: 'B1', part: 'cycler' }))
test('a lid joint keeps the finished axes visible until the command commits or rolls back', async () => {
  const { engine } = testMachine()
  engine.setManualTime(true)
  engine.observe(0, offset)
  const run = () =>
    engine.execute({ commandType: 'thermocycler/closeLid', id: engine.devices.at('B1').id, key: 'lid' })
  const cancelled = run()
  engine.tick(travel(offset, 'home', false).duration + 1)
  assert.equal(engine.progress.kind, 'joint')
  assert.deepEqual(engine.devices.pose, home)
  assert.equal(engine.motion.x, offset.x)
  engine.cancel()
  await assert.rejects(cancelled, { name: 'Cancelled' })
  assert.deepEqual(engine.devices.pose, offset)
  const done = run()
  engine.skip()
  await done
  assert.deepEqual(engine.devices.pose, home)
  const trace = engine.history.at(-1)
  assert.equal(trace.key, 'lid')
  assert.deepEqual(trace.motion.start, offset)
  assert.deepEqual(trace.motion.end, home)
  assert.ok(Object.isFrozen(trace.motion.end))
})
