import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { hardwareRequirements } from '../src/flex/runtime/runSetup.ts'
const flat = 'nest_96_wellplate_200ul_flat'
async function scene() {
  let state = {}
  for (const [slot, part] of Object.entries({
    extension: 'grip',
    left: 'single50',
    B1: flat,
    C2: 'plain-50ul',
  }))
    state = change(state, { kind: 'set', slot, part })
  const flex = new Flex(state)
  const { session } = await flex.prepareRun(hardwareRequirements(state))
  return { flex, session, engine: flex.engine }
}
function load(ctx, flex) {
  const tool = ctx.load_instrument(flex.pipettes.left.model, 'left')
  const plate = ctx.load_labware(flat, 'B1')
  const rack = ctx.load_labware(flex.engine.devices.spatial.labware('C2').load_name, 'C2')
  const seat = rack.wells_by_name().A1
  return { tool, plate, rack, seat }
}
test('a single session retains model identity across ownership and nozzle changes', async () => {
  const { flex, session, engine } = await scene()
  await session.run(async (ctx) => {
    const { tool, plate, seat } = load(ctx, flex)
    const well = plate.wells_by_name().B4
    const tip = seat.tip
    assert.ok(tip)
    await ctx.move_labware(plate, 'C3', { use_gripper: true })
    assert.equal(ctx.loaded_labwares.C3, plate)
    assert.equal(ctx.loaded_labwares.B1, undefined)
    assert.equal(well, plate.wells_by_name().B4)
    await tool.pick_up_tip(seat)
    assert.equal(tool.current_tip_source_well(), seat)
    assert.equal(tip.parent, flex.pipettes.left)
    assert.ok(tool.has_tip && !seat.has_tip)
    await assert.rejects(tool.drop_tip(well), { name: 'UnsupportedTipDestination' })
    await tool.move_to(well)
    const xy = engine.devices.spatial.anchorMm(flex.pipettes.left, 'A1').slice(0, 2)
    assert.ok(xy.every((v, i) => Math.abs(v - well.worldMm()[i]) < 1e-7))
    await tool.return_tip()
    assert.equal(tool.has_tip, false)
    assert.equal(seat.tip, tip)
    await ctx.move_labware(plate, 'B1')
    assert.equal(ctx.loaded_labwares.B1, plate)
  })
  assert.deepEqual(
    session.history.map((h) => h.command.commandType),
    ['moveLabware', 'pickUpTip', 'moveToWell', 'dropTip', 'moveLabware'],
  )
  assert.equal(session.status, 'completed')
  assert.ok(!engine.reserved)
})
test('stopping mid-transfer leaves the original seat or mount authoritative', async () => {
  for (const item of ['plate', 'tip']) {
    const { engine, session, flex } = await scene()
    engine.setManualTime(true)
    const ctx = session.start()
    const { tool, plate, seat } = load(ctx, flex)
    const before = flex.assembly
    const action = item === 'plate' ? ctx.move_labware(plate, 'C3') : tool.pick_up_tip(seat)
    engine.tick(500)
    assert.ok(engine.progress)
    session.pause()
    const frozen = engine.progress
    engine.tick(1000)
    assert.deepEqual(engine.progress, frozen)
    session.stop()
    await assert.rejects(action, { name: 'RunStopped' })
    assert.equal(flex.assembly, before)
    assert.equal(plate.mount, 'B1')
    assert.equal(seat.has_tip, true)
    assert.equal(engine.progress, undefined)
    assert.equal(session.history.at(-1).status, 'cancelled')
    assert.ok(!engine.reserved)
  }
})
test('instant, skipped and variable frame rates agree on state and virtual duration', async () => {
  const results = []
  for (const rate of [0, -1, 30, 60, 120]) {
    const { engine, session, flex } = await scene()
    engine.setManualTime(!!rate)
    await session.run(async (ctx) => {
      const { tool, seat, plate } = load(ctx, flex)
      for (const play of [
        () => ctx.move_labware(plate, 'C3'),
        () => tool.pick_up_tip(seat),
        () => tool.return_tip(),
      ]) {
        const p = play()
        if (rate < 0) session.skip()
        if (rate > 0) for (let i = 0; i < 8000 && engine.busy; i++) engine.tick(1000 / rate)
        assert.ok(!engine.busy)
        await p
      }
      results.push([plate.mount, tool.has_tip, seat.has_tip, engine.now, engine.motion])
    })
  }
  for (const result of results) assert.deepEqual(result, results[0])
})
test('an identical foreign model cannot be passed as a bound instance', async () => {
  const a = await scene(),
    b = await scene()
  const ctx = a.session.start(),
    x = load(ctx, a.flex),
    y = load(b.session.start(), b.flex)
  await assert.rejects(ctx.move_labware(y.plate, 'C3'), { name: 'LabwareNotLoadedError' })
  await assert.rejects(x.tool.pick_up_tip(y.seat), { name: 'InvalidWell' })
  assert.deepEqual(a.session.history, [])
  a.session.stop()
  b.session.stop()
})
