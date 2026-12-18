import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { supportedCommands } from '../src/flex/engine/engine.ts'
import index from '../data/compatibility/commands/index.json' with { type: 'json' }
import { change } from '../src/flex/runtime/assembly.ts'
import controlFixture from './reference/controls.json' with { type: 'json' }
import { compare, compareControls } from '../tools/upstream/compare.mjs'
import reference from './reference/official.json' with { type: 'json' }

test('each executable command has a pinned upstream definition or a local namespace', async () => {
  for (const name of supportedCommands) {
    assert.ok(name.startsWith('simulator/') || Object.hasOwn(index.commands, name), name)
  }
  const flex = new Flex()
  const api = flex.createProtocolContext()
  await api.home()
  assert.equal(flex.engine.history[0].commandType, 'home')
  for (const commandType of Object.keys(index.aliases)) {
    if (!supportedCommands.includes(commandType))
      await assert.rejects(flex.engine.execute({ commandType }), { name: 'UnsupportedCommand' })
  }
  assert.equal(flex.engine.history.length, 1)
})

function layout(entries) {
  return Object.entries(entries).reduce((s, [slot, part]) => change(s, { kind: 'set', slot, part }), {})
}
function createPlayer() {
  const steps = []
  let value = -1
  let fail = false
  return {
    begin(step) {
      steps.push(step)
      return {
        duration: 100,
        sample(ms) {
          if (fail && ms > 0) throw new Error('bad projection')
          if (step.kind === 'joint') value = step.from + ((step.to - step.from) * ms) / 100
        },
      }
    },
    changed() {},
    blocked: () => false,
    steps,
    get value() {
      return value
    },
    fail() {
      fail = true
    },
  }
}

test('the trace matches real virtual-engine results and rejects drift', async () => {
  const report = await compare()
  assert.equal(report.results.length, 6)
  assert.equal(report.rejections, 1)
  assert.equal(report.publicGetterDifferences.length, 3)
  const bad = structuredClone(reference)
  bad.cases[0].state.lid_position = 'open'
  await assert.rejects(compare(bad), /state mismatch/)
  const withResults = structuredClone(reference)
  for (const { commands } of withResults.cases) {
    for (const cmd of commands)
      cmd.result = cmd.commandType === 'heaterShaker/openLabwareLatch' ? { pipetteRetracted: true } : {}
  }
  await compare(withResults)
  const latch = withResults.cases.flatMap(c => c.commands).find(c => c.commandType === 'heaterShaker/openLabwareLatch')
  latch.result.pipetteRetracted = false
  await assert.rejects(compare(withResults), /command mismatch/)
})
test('empty-context controls retain booleans, timing units, messages and task order', async () => {
  const rows = await compareControls()
  assert.equal(rows.length, 8)
  const bad = structuredClone(controlFixture)
  bad.cases.at(-1).commands[0].params.task_ids.reverse()
  await assert.rejects(compareControls(bad), /trace mismatch/)
})
test('bindings describe this protocol, not every installed device', async () => {
  const flex = new Flex(layout({ B1: 'cycler', C1: 'shaker', D1: 'shaker', left: 'single50' }))
  const api = flex.createProtocolContext()
  assert.deepEqual(api.loaded_modules, {})
  const cycler = api.load_module('thermocyclerModuleV2')
  assert.equal(cycler, flex.deck.B1.module)
  assert.equal(api.load_instrument('flex_1channel_50', 'left'), flex.pipettes.left)
  assert.deepEqual(Object.keys(api.loaded_modules), ['B1'])
  const hs = api.load_module('heaterShakerModuleV1', 'D1')
  await hs.open_labware_latch()
  assert.equal(hs.labware_latch_status, 'idle_open')
  assert.equal(flex.deck.C1.module.labware_latch_status, 'idle_unknown')
  assert.throws(() => api.load_module('temperatureModuleV2', 'D1'))
  const next = flex.prepare({ kind: 'set', slot: 'D1', part: null })
  flex.engine.reconcile(next)
  assert.equal(api.loaded_modules.D1, undefined)
  await assert.rejects(hs.close_labware_latch(), { name: 'ModuleNotLoadedError' })
  await assert.rejects(flex.engine.execute({ commandType: 'no/such/operation' }), {
    name: 'UnsupportedCommand',
  })
  await assert.rejects(
    flex.engine.execute({ commandType: 'thermocycler/openLid', id: flex.deck.C1.module.id }),
    { name: 'WrongModuleTypeError' },
  )
})
test('pause, skip, cancellation, and projection failure preserve transaction boundaries', async () => {
  const player = createPlayer()
  const flex = new Flex(layout({ B1: 'cycler' }), player)
  const tc = flex.deck.B1.module
  const { engine } = flex
  engine.observe(0, { x: -72, y: -120, left: 0, right: 0, extension: 0 })
  const p = tc.close_lid()
  assert.equal(engine.busy, true)
  assert.deepEqual(
    player.steps.map((s) => s.kind),
    ['axes', 'joint'],
  )
  assert.equal(player.steps[0].path.end.x, 0)
  // The motion plan owns time even when this test maps each clip to 100 ms.
  engine.tick(player.steps[0].path.duration + player.steps[1].duration / 2)
  engine.pause()
  engine.tick(100)
  assert.equal(player.value, 0.5)
  assert.equal(tc.lid_position, 'in_between')
  assert.equal(tc.state.lid_position, 'open')
  await assert.rejects(tc.open_lid(), { name: 'DeviceBusy' })
  assert.throws(() => flex.prepare({ kind: 'preset', name: 'empty' }), { name: 'DeviceBusy' })
  engine.resume()
  engine.cancel()
  await assert.rejects(p, { name: 'Cancelled' })
  assert.equal(player.value, 1)
  assert.equal(engine.motion.locationRevision, 0)
  const done = tc.close_lid()
  engine.skip()
  assert.equal(await done, 'closed')
  assert.equal(engine.motion.locationRevision, 1)
  assert.equal(tc.lid_position, 'closed')
  const projected = tc.open_lid()
  player.fail()
  engine.tick(101)
  assert.match(engine.displayError.message, /bad projection/)
  assert.equal(tc.lid_position, 'in_between')
  assert.equal(tc.state.lid_position, 'closed')
  assert.equal(player.value, 0)
  engine.skip()
  await projected
  assert.equal(tc.lid_position, 'open')
  assert.deepEqual(
    engine.history.map((s) => s.status),
    ['cancelled', 'succeeded', 'succeeded'],
  )
})
test('completed motion and direct dispatch agree on endpoints', async () => {
  const s = layout({ extension: 'grip', B1: 'cycler', left: 'head200' })
  const a = new Flex(s),
    b = new Flex(s, createPlayer())
  for (const action of [
    (f) => f.robot.maintenance('lower96'),
    (f) => f.robot.open_gripper_jaw(),
    (f) => f.robot.close_gripper_jaw(),
    (f) => f.robot.open_door(),
    (f) => f.robot.close_door(),
    (f) => f.deck.B1.module.close_lid(),
  ]) {
    const result = await action(a)
    const job = action(b)
    while (b.engine.busy) b.engine.tick(35)
    assert.equal(await job, result)
    assert.deepEqual(a.engine.motion, b.engine.motion)
    assert.deepEqual(a.gripper.state, b.gripper.state)
    assert.equal(a.deck.B1.module.lid_position, b.deck.B1.module.lid_position)
    assert.equal(a.assembly, b.assembly)
    assert.equal(a.engine.motion.left, a.engine.motion.right)
  }
  assert.equal(a.engine.motion.left, 0)
  assert.equal(a.gripper.state.jawWidthMm, 60)
  const p = b.robot.open_door()
  b.engine.reconcile({})
  await assert.rejects(p, { name: 'Cancelled' })
})
test('reader transfer needs a gripper; loaded reader cannot be covered', async () => {
  const a = new Flex(layout({ C3: 'reader' }))
  await assert.rejects(a.deck.C3.module.close_lid(), { name: 'GripperNotAttached' })
  const b = new Flex(layout({ C3: 'reader', extension: 'grip', 'C3+': 'corning_96_wellplate_360ul_flat' }))
  await assert.rejects(b.deck.C3.module.close_lid(), { name: 'OccupiedReader' })
  assert.equal(b.engine.history.length, 0)
})

test('a redundant lid request preserves the jaw span and the lid blocks plate insertion', async () => {
  const a = new Flex(layout({ C3: 'reader', extension: 'grip' }))
  const reader = a.deck.C3.module
  await a.robot.open_gripper_jaw()
  await reader.open_lid()
  assert.equal(a.gripper.state.jawWidthMm, 92)
  await reader.close_lid()
  assert.equal(a.gripper.state.jawWidthMm, 60)
  const next = change(a.assembly, { kind: 'set', slot: 'C3+', part: 'corning_96_wellplate_360ul_flat' })
  assert.throws(() => a.engine.reconcile(next), { name: 'ReaderLidClosed' })
  assert.equal(a.assembly['C3+'], undefined)
  await reader.open_lid()
  a.engine.reconcile(next)
  assert.equal(a.assembly, next)
})
