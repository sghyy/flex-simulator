import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Flex,
  TemperatureModuleContext,
  VacuumModuleContext,
  FlexStackerContext,
  MagneticBlockContext,
  InstrumentContext,
} from '../src/flex/api/flex.ts'
import { hardwareTarget } from '../src/flex/api/hardwareTarget.ts'
import { change } from '../src/flex/runtime/assembly.ts'

test('typed objects distinguish a passive block and its shared carrier from the connected tower', async () => {
  const flex = new Flex()
  const { session } = await flex.prepareRun(
    hardwareTarget({
      C3: 'magneticBlockV1',
      C4: 'flexStackerModuleV1',
      left: 'flex_1channel_50',
      C1: 'temperatureModuleV2',
    }),
    'simulate',
  )
  await session.run(async (ctx) => {
    const block = ctx.load_module('magneticBlockV1', 'C3')
    const tower = ctx.load_module('flexStackerModuleV1', 'C4')
    assert.ok(block instanceof MagneticBlockContext)
    assert.ok(tower instanceof FlexStackerContext)
    assert.deepEqual(tower.get_stored_labware(), [])
    assert.ok(ctx.load_instrument('flex_1channel_50', 'left') instanceof InstrumentContext)
    const temp = ctx.load_module('temperatureModuleV2', 'C1')
    assert.ok(temp instanceof TemperatureModuleContext)
    assert.equal(block.usbPort, undefined)
    assert.notEqual(tower.usbPort, undefined)
    assert.equal(ctx.loaded_modules.C4, tower)
    assert.equal(ctx.loaded_modules.C3, block)
    await temp.start_set_temperature({ celsius: 22 })
    assert.equal(temp.status, 'heating')
    await ctx.delay({ seconds: 1 })
    assert.equal(temp.status, 'heating')
    await temp.await_temperature()
    assert.equal(temp.status, 'holding at target')
    await temp.deactivate()
    assert.equal(temp.target, null)
  })
  assert.equal(flex.engine.now, 1500)
})
test('timer overlaps foreground commands and explicit confirmation never auto-resumes', async () => {
  const flex = new Flex()
  const { session } = await flex.prepareRun({ positions: {} })
  const ctx = session.start()
  const timer = await ctx.create_timer({ seconds: 5 })
  await ctx.set_rail_lights(false)
  await ctx.comment('Preview')
  await ctx.delay({ seconds: 2 })
  const prompt = ctx.pause('Continue preview')
  assert.equal(session.prompt, 'Continue preview')
  session.skip()
  assert.equal(session.status, 'waiting')
  ctx.resume()
  await prompt
  await ctx.wait_for_tasks([timer])
  assert.equal(flex.engine.now, 5000)
  assert.equal(ctx.rail_lights_on, false)
  await session.finish()
  assert.equal(flex.engine.clock.tasks.length, 0)
  const next = await flex.prepareRun({ positions: {} })
  await assert.rejects(next.session.run((ctx) => ctx.wait_for_tasks([timer])))
  assert.equal(next.session.status, 'failed')
})
test('virtual module state transitions never coerce unhandled actions into success', async () => {
  const flex = new Flex(change({}, { kind: 'preset', name: 'full' }))
  const ctx = flex.createProtocolContext()
  const hs = ctx.load_module('heaterShakerModuleV1', 'C3')
  await hs.open_labware_latch()
  await assert.rejects(hs.set_shake_speed({ rpm: 0 }), { name: 'LatchNotClosed' })
  await hs.close_labware_latch()
  await assert.rejects(hs.set_shake_speed({ rpm: NaN }), { name: 'InvalidSetpoint' })
  await hs.set_and_wait_for_shake_speed({ rpm: 500 })
  await assert.rejects(hs.open_labware_latch(), { name: 'ShakerActive' })
  assert.equal(hs.current_speed, 500)
  await hs.deactivate_shaker()
  await hs.open_labware_latch()
  const tc = ctx.load_module('thermocyclerModuleV2')
  await tc.start_set_lid_temperature({ temperature: 25 })
  await tc.set_block_temperature({ temperature: 25 })
  assert.equal(tc.lid_temperature_status, 'holding at target')
  assert.equal(tc.block_temperature_status, 'holding at target')
  await tc.deactivate()
  assert.equal(tc.block_temperature_status, 'idle')
  const prepared = await flex.prepareRun({ positions: { A3: 'vacuumShort' } }, 'simulate')
  const vacuum = prepared.context.load_module('vacuumModuleV1', 'A3')
  assert.ok(vacuum instanceof VacuumModuleContext)
  await vacuum.open_vent()
  assert.equal(vacuum.vent_open, true)
  await vacuum.close_vent()
  assert.equal(vacuum.vent_open, false)
})
