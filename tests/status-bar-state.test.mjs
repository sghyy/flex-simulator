import test from 'node:test'
import assert from 'node:assert/strict'
import { Engine } from '../src/flex/engine/engine.ts'
import { Devices } from '../src/flex/runtime/devices.ts'

test('status strip requests are independent from rail lights and location state', async () => {
  const engine = new Engine(new Devices())
  await engine.execute({ commandType: 'setRailLights', on: false })
  const before = engine.snapshot()
  for (const [index, animation] of ['off', 'updating', 'confirm', 'confirm', 'disco', 'idle'].entries()) {
    await engine.execute({ commandType: 'setStatusBar', animation })
    const view = engine.snapshot()
    assert.equal(view.statusBar, ['confirm', 'disco'].includes(animation) ? 'idle' : animation)
    assert.equal(view.statusBarAnimation, animation)
    assert.equal(view.statusBarRevision, index + 1)
    assert.equal(view.railLights, false)
    assert.equal(view.locationRevision, before.locationRevision)
    assert.deepEqual(view.motion, before.motion)
    assert.deepEqual(engine.history.at(-1).params, { animation })
    assert.deepEqual(engine.history.at(-1).result, {})
  }
  assert.equal(before.statusBarRevision, 0)
  const after = engine.snapshot()
  for (const animation of ['invalid', 0, undefined]) {
    await assert.rejects(engine.execute({ commandType: 'setStatusBar', animation }), {
      name: 'InvalidStatusBarAnimation',
    })
  }
  assert.deepEqual(engine.snapshot(), after)
})
