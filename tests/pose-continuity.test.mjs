import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { home, travel } from '../src/flex/motion/gantry.ts'
import { shakerConflict } from '../src/flex/engine/engine.ts'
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
  assert.equal(engine.history.at(-1).result, undefined)
  const done = run()
  engine.skip()
  await done
  assert.deepEqual(engine.devices.pose, home)
  const trace = engine.history.at(-1)
  assert.deepEqual(trace.result, {})
  assert.equal(trace.key, 'lid')
  assert.deepEqual(trace.motion.start, offset)
  assert.deepEqual(trace.motion.end, home)
  assert.ok(Object.isFrozen(trace.motion.end))
})

test('latch and orbit check different neighbours and do not require horizontal home', async () => {
  for (const [last, latch, shake] of [
    [undefined, true, true],
    ['C2', true, true],
    ['C1', true, true],
    ['C3', true, true],
    ['D2', false, true],
    ['B2', false, true],
    ['B3', false, false],
    ['C4', false, false],
  ]) {
    assert.equal(shakerConflict('C2', last, 'latch'), latch)
    assert.equal(shakerConflict('C2', last, 'shake'), shake)
  }
  const { engine } = new Flex(change({}, { kind: 'set', slot: 'C1', part: 'shaker' }))
  const issue = (action) =>
    engine.execute({ commandType: 'heaterShaker/' + action, id: engine.devices.at('C1').id })
  engine.observe(0, offset)
  await issue('openLabwareLatch')
  assert.deepEqual(engine.devices.pose, { ...offset, left: 0 })
  assert.equal(engine.history.at(-1).motion.intent.kind, 'retract')
  assert.deepEqual(engine.history.at(-1).result, { pipetteRetracted: true })
  await issue('closeLabwareLatch')
  assert.equal(engine.history.at(-1).motion, undefined)
  assert.deepEqual(engine.history.at(-1).result, {})
})

test('opening a distant latch keeps the current marker and reports no withdrawal', async () => {
  let layout = {}
  for (const [slot, part] of Object.entries({ left: 'single50', C1: 'shaker', D2: 'nest_96_wellplate_2ml_deep' }))
    layout = change(layout, { kind: 'set', slot, part })
  const { engine } = new Flex(layout)
  const id = engine.devices.at('C1').id
  await engine.execute({ commandType: 'heaterShaker/closeLabwareLatch', id })
  await engine.execute({
    commandType: 'moveToWell', id: engine.devices.at('left').id, slot: 'D2', well: 'A1', nozzle: 'A1',
  })
  const pose = engine.devices.pose
  await engine.execute({ commandType: 'heaterShaker/openLabwareLatch', id })
  assert.deepEqual(engine.history.at(-1).result, { pipetteRetracted: false })
  assert.equal(engine.history.at(-1).motion, undefined)
  assert.deepEqual(engine.devices.pose, pose)
})

test('a cycler home at the origin invalidates references without a synthetic animation', async () => {
  const { engine } = testMachine()
  engine.setManualTime(true)
  await engine.execute({ commandType: 'thermocycler/openLid', id: engine.devices.at('B1').id })
  assert.equal(engine.busy, false)
  assert.equal(engine.motion.locationRevision, 1)
  assert.deepEqual(engine.history[0].motion.intent, { kind: 'home', reason: 'cycler-lid' })
  assert.deepEqual(engine.history[0].result, {})
})
