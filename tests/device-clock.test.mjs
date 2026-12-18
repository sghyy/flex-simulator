import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { hardwareTarget } from '../src/flex/api/hardwareTarget.ts'
import { SimulationClock } from '../src/flex/engine/clock.ts'

test('an independent clock and task identities survive waits without consuming wall time', async () => {
  const clock = new SimulationClock()
  assert.throws(() => {
    clock.speed = 0
  })
  assert.throws(() => clock.create(NaN))
  const task = clock.create(50, 'a')
  clock.advance(20)
  assert.equal(clock.remaining([task], 'a'), 30)
  assert.throws(() => clock.remaining([task], 'b'))
  clock.release('a')
  assert.throws(() => clock.remaining([task], 'a'))
})
test('duration, step, speed, skip and paused time are properties of the plan', async () => {
  const f = new Flex()
  f.engine.setManualTime(true)
  const { session } = await f.prepareRun(hardwareTarget({}))
  session.start()
  const work = session.execute({ commandType: 'waitForDuration', durationMs: 1500 })
  f.engine.clock.speed = 2
  f.engine.tick(200)
  assert.equal(f.engine.now, 400)
  session.pause()
  f.engine.tick(10000)
  assert.equal(f.engine.now, 400)
  f.engine.step(200)
  assert.equal(f.engine.now, 600)
  session.resume()
  session.skip()
  await work
  assert.equal(f.engine.now, 1500)
  await session.finish()
  assert.equal(session.history[0].endedMs, 1500)
})
test('reader reference plan uses identical simulation time at 30, 60, 120 FPS, variable intervals and no display', async () => {
  const times = []
  for (const frames of [[], [1000 / 30], [1000 / 60], [1000 / 120], [3, 11, 27, 18, 7, 43]]) {
    const f = new Flex()
    const { session } = await f.prepareRun(
      hardwareTarget({ C3: 'absorbanceReaderV1', extension: 'grip' }),
      'simulate',
    )
    const context = session.start()
    f.engine.setManualTime(frames.length !== 0)
    const mod = context.load_module('absorbanceReaderV1', 'C3')
    const action = mod.close_lid()
    let i = 0
    const owners = new Set()
    while (f.engine.busy && i < 20000) {
      const frame = f.engine.progress
      if (frame?.kind === 'reader') owners.add(frame.parent)
      f.engine.tick(frames[i++ % frames.length])
    }
    await action
    await session.finish()
    times.push(f.engine.now)
    assert.equal(f.deck.C3.module.is_lid_on(), true)
    if (frames.length) assert.ok(owners.has('extension'))
  }
  assert.ok(times[0] > 0)
  assert.equal(new Set(times).size, 1)
})
