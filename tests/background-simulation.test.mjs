import test from 'node:test'
import assert from 'node:assert/strict'
import { SimulationClock } from '../src/flex/simulation/clock.ts'
import { ModuleEffects } from '../src/flex/engine/moduleEffects.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { hardwareRequirements } from '../src/flex/runtime/runSetup.ts'
import { Flex } from '../src/flex/api/flex.ts'

test('idle ticks advance loops alongside timers, while a skip drains only finite work', () => {
  const clock = new SimulationClock()
  assert.equal(clock.advanceIdle(200), false)
  const a = clock.create(50, 'a')
  const b = clock.create(150, 'b')
  clock.speed = 2
  assert.equal(clock.advanceIdle(40, 120, true), true)
  assert.equal(clock.now, 80)
  assert.equal(clock.task(a).status, 'completed')
  clock.release('a')
  assert.equal(clock.remaining([b], 'b'), 70)
  clock.advanceIdle(Infinity, 120, true)
  assert.equal(clock.now, 150)
  assert.equal(clock.task(b).status, 'completed')
  assert.equal(clock.advanceIdle(Infinity, 120, true), false)
  assert.equal(clock.now, 150)
  clock.advanceIdle(40, 120, true)
  assert.equal(clock.now, 230)
  clock.advanceIdle(40, 250, false)
  assert.equal(clock.now, 250)
  assert.equal(clock.advanceIdle(10, 250, false), false)
})

test('clock rejects invalid input and overflowing deadlines without corrupting the timebase', () => {
  const clock = new SimulationClock()
  for (const v of [-1, NaN, -Infinity]) assert.throws(() => clock.advanceIdle(v, 50), RangeError)
  assert.throws(() => clock.advanceIdle(1, Infinity), RangeError)
  clock.advance(Number.MAX_VALUE)
  assert.throws(() => clock.advance(Number.MAX_VALUE), RangeError)
  assert.throws(() => clock.create(Number.MAX_VALUE), RangeError)
  assert.equal(clock.tasks.length, 0)
  assert.equal(clock.now, Number.MAX_VALUE)
})

function fixture() {
  const devices = new Devices()
  const effects = new ModuleEffects()
  let assembly = {}
  for (const slot of ['D1', 'D3']) assembly = change(assembly, { kind: 'set', slot, part: 'shaker' })
  devices.reconcile(assembly)
  const left = devices.at('D1')
  const right = devices.at('D3')
  for (const device of [left, right]) devices.commit(device, { labware_latch_status: 'closed' })
  function apply(device, op, value, now) {
    const effect = effects.plan('heaterShaker/' + op, device, value, now)
    effect.commit?.(now + effect.duration)
    devices.commit(device, effect.changes)
  }
  return { devices, effects, left, right, apply }
}

test('loop phase is measured from commit, survives rate changes and stays instance-local', () => {
  const { devices, effects, left, right, apply } = fixture()
  apply(left, 'setAndWaitForShakeSpeed', 600, 0)
  assert.equal(effects.orbitTurns(left, 350), 0)
  assert.equal(effects.orbitTurns(left, 475), 1.25)
  apply(left, 'setShakeSpeed', 300, 475)
  apply(right, 'setShakeSpeed', 600, 475)
  assert.equal(effects.orbitTurns(left, 475), 1.25)
  assert.equal(effects.orbitTurns(left, 575), 1.75)
  assert.equal(effects.orbitTurns(right, 575), 1)
  assert.equal(effects.deadline, 0)
  // An uncommitted plan (e.g. cancelled during the final movement) has no effect.
  effects.plan('heaterShaker/deactivateShaker', right, undefined, 575)
  assert.equal(effects.orbitTurns(right, 675), 2)
  apply(left, 'deactivateShaker', undefined, 675)
  assert.equal(effects.orbitTurns(left, 1025), undefined)
  assert.equal(effects.hasContinuous(devices, 1025), true)
  assert.equal(effects.orbitTurns(right, 1025), 5.5)
  apply(right, 'deactivateShaker', undefined, 1025)
  assert.equal(effects.hasContinuous(devices, 1375), false)
})

test('replacing a device at the same address invalidates all pending work for the old identity', () => {
  const { devices, effects, left, right, apply } = fixture()
  devices.commit(left, { shakeSpeedRpm: 600 })
  assert.equal(effects.hasContinuous(devices, 100), true)
  assert.equal(effects.orbitTurns(left, 225), 1.25)
  apply(left, 'setTargetTemperature', 20, 100)
  apply(right, 'setTargetTemperature', 30, 200)
  const previous = devices.assembly
  devices.reconcile({ ...previous, D1: { ...previous.D1, id: 'new-identity' } })
  effects.reconcile()
  assert.equal(effects.hasContinuous(devices, 400), false)
  assert.equal(effects.transition(left, 'block', 400), undefined)
  assert.equal(effects.orbitTurns(left, 400), undefined)
  assert.equal(effects.sample(devices, 1600), false)
  assert.equal(effects.sample(devices, 1700), true)
  assert.equal(effects.sample(devices, 1700), false)
  assert.equal(right.state.temperatureStatus, 'holding')
  assert.equal(devices.at('D1').state.temperatureStatus, undefined)
})

test('retargeting preserves interpolation, cancels outdated deadlines and hides unknown initial values', () => {
  const { devices, effects, left, apply } = fixture()
  const at = (ms) => effects.transition(left, 'block', ms)
  apply(left, 'setTargetTemperature', 10, 0)
  assert.equal(at(750).value, undefined)
  assert.equal(at(750).fraction, 0.5)
  effects.sample(devices, 1500)
  apply(left, 'setTargetTemperature', 30, 1500)
  assert.equal(at(2250).value, 20)
  apply(left, 'setTargetTemperature', 40, 2250)
  assert.equal(at(2250).value, 20)
  assert.equal(effects.sample(devices, 3000), false)
  assert.equal(at(3000).value, 30)
  assert.equal(effects.plan('heaterShaker/waitForTemperature', left, undefined, 3000).duration, 750)
  apply(left, 'deactivateHeater', undefined, 3000)
  assert.equal(at(3000), undefined)
  assert.equal(effects.deadline, 0)
  assert.equal(effects.sample(devices, 4000), false)
  assert.equal(left.state.temperatureStatus, 'idle')
})

test('headless engine keeps loops running during user input, freezes all on pause and skips only timers', async () => {
  const flex = new Flex(fixture().devices.assembly)
  const { engine } = flex
  const device = engine.devices.at('D1')
  const { session } = await flex.prepareRun(hardwareRequirements(flex.assembly))
  const context = session.start()
  engine.devices.commit(device, { shakeSpeedRpm: 600 })
  const timer = await context.create_timer({ seconds: 1 })
  const waiting = context.pause('Confirm')
  assert.equal(session.status, 'waiting')
  engine.tick(125)
  assert.equal(engine.orbitTurns(device), 1.25)
  engine.tick(Infinity)
  assert.equal(engine.now, 1000)
  assert.equal(timer.done, true)
  assert.equal(engine.continuousPending, true)
  assert.equal(engine.backgroundPending, false)
  assert.equal(session.status, 'waiting')
  context.resume()
  await waiting
  session.pause()
  engine.tick(123)
  assert.equal(engine.orbitTurns(device), 10)
  session.resume()
  engine.tick(50)
  assert.equal(engine.orbitTurns(device), 10.5)
  await session.finish()
  assert.equal(engine.clock.tasks.length, 0)
  engine.pause()
  engine.tick(500)
  assert.equal(engine.now, 1050)
  engine.resume()
  engine.tick(50)
  assert.equal(engine.orbitTurns(device), 11)
})

test('cancelling a stop restores only the interrupted loop phase while other devices keep progressing', async () => {
  const flex = new Flex(fixture().devices.assembly)
  const { engine } = flex
  const left = engine.devices.at('D1')
  const right = engine.devices.at('D3')
  for (const d of [left, right]) engine.devices.commit(d, { shakeSpeedRpm: 600 })
  engine.setManualTime(true)
  engine.tick(125)
  const stopped = left.deactivate_shaker()
  engine.tick(75)
  engine.cancel()
  await assert.rejects(stopped, { name: 'Cancelled' })
  assert.equal(engine.orbitTurns(left), 1.25)
  assert.equal(engine.orbitTurns(right), 2)
  engine.tick(25)
  assert.equal(engine.orbitTurns(left), 1.5)
  assert.equal(engine.orbitTurns(right), 2.25)
})
