import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex, Task } from '../src/flex/api/flex.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { hardwareRequirements } from '../src/flex/runtime/runSetup.ts'

function full() {
  return new Flex(change({}, { kind: 'preset', name: 'full' }))
}

test('API metadata addresses modules independently from their physical carriers', async () => {
  const flex = full()
  const context = flex.createProtocolContext()
  assert.deepEqual(flex.modules.map((m) => [m.type, m.parent]), [
    ['thermocyclerModuleType', 'B1'],
    ['flexStackerModuleType', 'A4'],
    ['magneticBlockType', 'B2'],
    ['absorbanceReaderType', 'B3'],
    ['temperatureModuleType', 'C1'],
    ['heaterShakerModuleType', 'C3'],
  ])
  for (const item of flex.modules) {
    assert.equal(item.api_version, context.api_version)
    assert.equal(item.serial_number, item.id)
    assert.equal(item, await context.load_module({ module_name: item.model, location: item.parent }))
  }
  const reader = flex.deck.B3.module
  assert.equal(reader.labware, null)
  assert.equal(reader.is_lid_on(), reader.state.is_lid_on)
  assert.equal(flex.deck.B2.module.labware.device, flex.engine.devices.at('B2+'))
})

test('binding mounted objects validates identity, namespace, adapter role and run lifetime', async () => {
  const flex = full()
  const { session } = await flex.prepareRun(hardwareRequirements(flex.assembly))
  const context = session.start()
  const block = await context.load_module({ module_name: 'magneticBlockV1', location: 'B2' })
  const ware = block.labware
  const lookup = { name: ware.load_name, version: ware.version, namespace: ware.namespace }
  await assert.rejects(block.load_labware({ ...lookup, namespace: 'another' }), { name: 'LabwareNotLoadedError' })
  await assert.rejects(block.load_labware({ ...lookup, version: -1 }), { name: 'LabwareNotLoadedError' })
  await assert.rejects(block.load_adapter(lookup), { name: 'InvalidAdapter' })
  await assert.rejects(block.load_labware({ ...lookup, lid: 'absent' }), { name: 'LabwareNotLoadedError' })
  assert.equal(context.loaded_labwares['B2+'], undefined)
  assert.equal(await block.load_labware_by_name({ ...lookup, label: 'Display' }), ware)
  assert.equal(ware.name, 'Display')
  assert.equal(context.loaded_labwares['B2+'], ware)
  const module = await context.load_module({ module_name: 'heaterShakerModuleV1', location: 'C3' })
  const adapter = module.labware
  assert.equal(await module.load_adapter({ name: adapter.load_name }), adapter)
  assert.equal(context.loaded_labwares['C3+'], adapter)
  await session.finish()
  assert.equal(block.valid, false)
  await assert.rejects(block.load_labware(lookup))
  assert.deepEqual(context.loaded_labwares, {})
})

test('background handles use virtual dates, run ownership and stable replay bindings', async () => {
  const flex = full()
  const target = hardwareRequirements(flex.assembly)
  const { session } = await flex.prepareRun(target)
  const ctx = session.start()
  const display = await ctx.load_module({ module_name: 'temperatureModuleV2', location: 'C1' })
  assert.equal(display.temperature, 0)
  const task = await display.start_set_temperature({ celsius: 1 })
  assert.ok(task instanceof Task)
  assert.ok(task.started && !task.done && !task.cancelled)
  assert.equal(task.finished_at, null)
  assert.equal(task.created_at.getTime(), 0)
  task.created_at.setTime(555)
  assert.equal(task.created_at.getTime(), 0)
  await ctx.wait_for_tasks({ tasks: [task] })
  assert.equal(task.done, true)
  assert.equal(task.finished_at.getTime(), flex.engine.now)
  assert.equal(display.temperature, display.target)
  await session.finish()
  const again = (await flex.prepareRun(target)).session
  await again.replay(session.history)
  assert.notEqual(again.history[0].result, session.history[0].result)
  assert.equal(again.history[1].command.taskIds[0], again.history[0].result)
  assert.equal(flex.engine.clock.tasks.length, 0)
})

test('replacement, detachment and supersession invalidate only their own unfinished display tasks', async () => {
  const flex = full()
  const { engine } = flex
  const ctx = flex.createProtocolContext()
  const first = flex.deck.B1.module
  assert.equal(first.block_temperature, null)
  assert.equal(first.lid_temperature, null)
  const pending = await first.start_set_block_temperature({ temperature: 1 })
  const other = await first.start_set_lid_temperature({ temperature: 1 })
  const next = await first.start_set_block_temperature({ temperature: 2 })
  assert.ok(pending.cancelled && !pending.done && !other.cancelled && !next.cancelled)
  await assert.rejects(ctx.wait_for_tasks({ tasks: [pending] }), { name: 'InvalidTasks' })
  await ctx.wait_for_tasks({ tasks: [other, next] })
  assert.equal(first.block_temperature, 2)
  assert.equal(first.lid_temperature, 1)
  const cooling = await first.start_set_block_temperature({ temperature: 0 })
  engine.tick(750)
  assert.equal(first.block_temperature_status, 'cooling')
  assert.equal(first.block_temperature, 1)
  const second = flex.deck.C3.module
  assert.equal(second.current_temperature, 23)
  const standalone = await second.set_target_temperature({ celsius: 1 })
  engine.reconcile(flex.prepare({ kind: 'set', slot: 'B1', part: null }))
  assert.ok(cooling.cancelled && !standalone.cancelled)
  await ctx.wait_for_tasks({ tasks: [standalone] })
  assert.equal(second.current_temperature, 1)
  assert.equal(standalone.done, true)
  assert.throws(() => first.block_temperature, { name: 'ModuleNotLoadedError' })
})

test('unmodeled options and invalid targets fail before changing module state', async () => {
  const flex = full()
  const display = flex.deck.C1.module
  await assert.rejects(display.await_temperature({ celsius: 0 }), { name: 'TargetMismatch' })
  const cycler = flex.deck.B1.module
  await assert.rejects(cycler.set_block_temperature({ temperature: 0, ramp_rate: 0 }), {
    name: 'UnsupportedThermalModel',
  })
  assert.equal(flex.engine.history.length, 0)
  assert.equal(flex.engine.clock.tasks.length, 0)
  const context = (await flex.prepareRun({ positions: { A3: 'vacuumShort' } }, 'simulate')).context
  const vacuum = await context.load_module({ module_name: 'vacuumModuleV1', location: 'A3' })
  assert.deepEqual(vacuum.manifold_dock, { addressable_area_name: 'vacuumModuleV1DockA4' })
  assert.ok(Object.isFrozen(vacuum.manifold_dock))
  assert.ok(vacuum.max_gauge_pressure_mbar < vacuum.min_gauge_pressure_mbar)
  await assert.rejects(vacuum.open_vent({ equalize_timeout_s: 0 }), { name: 'UnsupportedPressureModel' })
})

test('a paused joint keeps its transient state separate from the last committed latch status', async () => {
  const flex = full()
  const { engine } = flex
  engine.setManualTime(true)
  const module = flex.deck.C3.module
  const open = module.open_labware_latch()
  engine.tick(300)
  engine.pause()
  assert.equal(module.labware_latch_status, 'opening')
  assert.equal(module.state.labware_latch_status, 'unknown')
  engine.resume()
  engine.cancel()
  await assert.rejects(open, { name: 'Cancelled' })
  assert.equal(module.labware_latch_status, 'idle_unknown')
  engine.setManualTime(false)
  await module.close_labware_latch()
  assert.equal(module.labware_latch_status, 'idle_closed')
  const task = await module.set_shake_speed({ rpm: 1 })
  assert.equal(task.created_at.getTime(), Math.trunc(engine.now))
  assert.equal(task.done, false)
  assert.equal(module.speed_status, 'speeding up')
  await flex.createProtocolContext().wait_for_tasks({ tasks: [task] })
  assert.equal(task.done, true)
  assert.equal(module.speed_status, 'holding at target')
  engine.setManualTime(true)
  const stop = module.deactivate_shaker()
  assert.equal(module.speed_status, 'slowing down')
  engine.skip()
  await stop
  assert.equal(module.speed_status, 'idle')
})

test('closing the session invalidates its unfinished task without rewinding committed state', async () => {
  const flex = full()
  const { session } = await flex.prepareRun(hardwareRequirements(flex.assembly))
  const context = session.start()
  const handle = await context.load_module({ module_name: 'temperatureModuleV2', location: 'C1' })
  const task = await handle.start_set_temperature({ celsius: 1 })
  session.stop()
  assert.ok(task.cancelled && !task.done)
  assert.equal(task.finished_at, null)
  assert.equal(flex.engine.clock.tasks.length, 0)
  flex.engine.tick(Infinity)
  assert.equal(flex.deck.C1.module.temperature, 1)
  assert.equal(task.cancelled, true)
  await assert.rejects(flex.createProtocolContext().wait_for_tasks({ tasks: [task] }), { name: 'InvalidTasks' })
})

test('stacker capacity uses definition overlap, never counts shuttle contents as stored stock', () => {
  const flex = full()
  const tower = flex.deck.A4.module
  const plate = flex.deck.C2.item.labware
  assert.ok(tower.labware)
  assert.deepEqual(tower.get_stored_labware(), [])
  const labware = Array(90).fill(plate)
  const result = tower.get_max_storable_labware_from_list({ labware })
  assert.equal(result.length, 46)
  assert.equal(tower.get_max_storable_labware_from_list({ labware, stacking_offset_z: 0 }).length, 43)
  assert.equal(result[0], plate)
  assert.equal(labware.length, 90)
  assert.throws(() => tower.get_max_storable_labware_from_list({ labware, stacking_offset_z: plate.sizeMm[2] }),
    { name: 'InvalidStackingOffset' })
  assert.throws(() => tower.get_max_storable_labware_from_list({ labware: [plate, full().deck.C2.item.labware] }),
    { name: 'UnsupportedStackerGroup' })
})
