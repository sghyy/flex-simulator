import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Flex } from '../src/flex/api/flex.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { hardwareRequirements } from '../src/flex/runtime/runSetup.ts'
import { reviewAssembly } from './fixtures/reviewAssembly.mjs'

test('background display indicators advance only with virtual time and settle on skip', async () => {
  const flex = new Flex(change({}, {kind:'preset',name:'full'}))
  const {session} = await flex.prepareRun(hardwareRequirements(flex.assembly))
  const context = session.start()
  const module = await context.load_module({module_name:'thermocyclerModuleV2'})
  assert.equal(module.current_cycle_index,null)
  const display = {steps:[{temperature:0}],repetitions:2}
  const task = await module.start_execute_profile(display)
  assert.equal(module.total_step_count,1)
  assert.equal(module.total_cycle_count,2)
  assert.equal(module.current_cycle_index,1)
  assert.equal(module.current_step_index,1)
  assert.equal(module.hold_time,0)
  assert.equal(module.block_temperature,null)
  assert.ok(Object.isFrozen(session.history.at(-1).command.frames[0]))
  display.steps[0].temperature = NaN
  session.pause()
  flex.engine.tick(Infinity)
  assert.equal(module.current_cycle_index,1)
  session.resume()
  flex.engine.tick((task.created_at.getTime() + 1501) / flex.engine.clock.speed)
  assert.equal(module.current_cycle_index,2)
  await context.wait_for_tasks({tasks:[task]})
  assert.equal(task.done,true)
  assert.equal(module.current_cycle_index,null)
  assert.equal(module.block_temperature,0)
  await module.execute_profile({steps:[{temperature:0}], repetitions:1})
  assert.equal(module.current_cycle_index,null)
  await assert.rejects(module.start_execute_profile(display),{name:'InvalidDisplayProfile'})
  assert.equal(session.status,'failed')
})

test('removal and run teardown drop pending indicators, no late changes on replacement', async () => {
  const f = new Flex()
  const {session} = await f.prepareRun({positions:{A3:'vacuumShort'}},'simulate')
  const ctx = session.start()
  const module = await ctx.load_module({module_name:'vacuumModuleV1',location:'A3'})
  await assert.rejects(module.start_set_vacuum_power({percent_power:0}),{name:'UnsupportedDisplayTiming'})
  const pending = await module.start_set_vacuum_power({percent_power:0,duration_s:0})
  assert.equal(module.state.pumpMode,'power')
  await module.stop_vacuum_pump()
  assert.ok(pending.cancelled)
  assert.equal(module.state.pumpMode,'off')
  const next = await module.start_set_vacuum_pressure({gauge_pressure_mbar:0,duration_s:0})
  await ctx.wait_for_tasks({tasks:[next]})
  assert.equal(module.state.pumpMode,'off')
  const last = await module.start_execute_profile({steps:[{enable_pump:false}]})
  session.stop()
  assert.ok(last.cancelled)
  assert.equal(f.deck.A3.module.state.pumpMode,'off')
  f.engine.reconcile({})
  f.engine.tick(Infinity)
  assert.equal(f.modules.length,0)
})

test('assembly changes invalidate display tasks and remove timeline references', async () => {
  const f = new Flex(change({}, {kind:'preset',name:'full'}))
  const module = f.deck.B1.module
  const active = await module.start_execute_profile({steps:[{temperature:0}],repetitions:1})
  f.engine.reconcile({})
  assert.ok(active.cancelled)
  assert.throws(() => module.current_cycle_index)
  assert.equal(f.engine.indicators.view(module),null)
})

test('in-memory capture is optional, copies results and rejects missing frames', async () => {
  const f = new Flex()
  const api = f.createProtocolContext()
  await assert.rejects(api.capture_image(),{name:'CameraUnavailable'})
  let size
  f.bindFrameCapture(async arg => { size = arg; return new Uint8Array([1]) })
  await assert.rejects(api.capture_image({resolution:[-1,100]}),{name:'InvalidResolution'})
  await api.capture_image({resolution:[80,80],filename:'snapshot'})
  assert.deepEqual(size,[80,80])
  const data = api.captured_images.snapshot
  data[0]=0
  assert.equal(api.captured_images.snapshot[0],1)
  await assert.rejects(api.capture_image({filename:'snapshot'}),{name:'InvalidFilename'})
})

test('retracted XY display motion uses one queue and rejects unknown or invalid axes', async () => {
  const f = new Flex()
  const robot = f.robot
  await robot.move_axes_relative({axis_map:{X:-1}})
  assert.equal(robot.position.x,-1)
  await robot.move_axes_to({axis_map:{x:477.2}})
  assert.equal(robot.position.x,0)
  const saved = f.snapshot()
  await assert.rejects(robot.move_axes_to({axis_map:{Z_L:0}}),{name:'UnsupportedAxisMap'})
  await assert.rejects(robot.move_axes_relative({axis_map:{y:1}}),{name:'OutOfBounds'})
  await assert.rejects(robot.move_axes_relative({axis_map:{y:-1},speed:-1}),{name:'InvalidSpeed'})
  assert.deepEqual(f.snapshot(),saved)
  const ctx = new Flex(reviewAssembly(1)).createProtocolContext()
  const tool = await ctx.load_instrument({instrument_name:'flex_1channel_50'})
  assert.equal(await tool.home(),tool)
  await tool.delay()
  await assert.rejects(tool.delay({args:[0]}),{name:'UnsupportedAPIError'})
})
