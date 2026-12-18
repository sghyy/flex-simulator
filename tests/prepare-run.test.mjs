import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { hardwareTarget } from '../src/flex/api/hardwareTarget.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { planHardware } from '../src/flex/runtime/runSetup.ts'

const target = hardwareTarget({ left: 'flex_1channel_50', B1: 'thermocyclerModuleV2' }, { B1: 3 })

test('verify is the default and a mismatch cannot start a run or change the device', async () => {
  const initial = change({}, { kind: 'preset', name: 'showcase' })
  const flex = new Flex(initial)
  const tool = flex.pipettes.left
  const result = await flex.prepareRun(target)
  assert.equal(result.strategy, 'verify')
  assert.equal(result.ready, false)
  assert.equal(result.context, undefined)
  assert.equal(result.changed, false)
  assert.deepEqual(result.changes, planHardware(initial, target).changes)
  assert.equal(flex.assembly, initial)
  assert.equal(flex.pipettes.left, tool)
  assert.deepEqual(flex.engine.history, [])
  await assert.rejects(flex.prepareRun(target, 'typo'), { name: 'InvalidRunStrategy' })
  await assert.rejects(flex.prepareRun({ positions: { A1: 'unknown' } }, 'simulate'))
  assert.equal(flex.assembly, initial)
})

test('manual and automatic preparation bind the same API, with separate run contexts', async () => {
  const flex = new Flex()
  const simulated = await flex.prepareRun(target, 'simulate')
  assert.equal(simulated.changed, true)
  const machine = flex.assembly
  const ctx = simulated.context
  assert.deepEqual(ctx.loaded_modules, {})
  assert.deepEqual(ctx.loaded_instruments, {})
  const tool = ctx.load_instrument('flex_1channel_50', 'left')
  const module = ctx.load_module('thermocyclerModuleV2')
  assert.equal(module.usbPort, 3)
  await module.close_lid()
  for (const strategy of ['verify', 'simulate']) {
    const result = await flex.prepareRun(target, strategy)
    assert.equal(result.ready, true)
    assert.equal(result.changed, false)
    assert.deepEqual(result.changes, [])
    assert.equal(flex.assembly, machine)
    assert.notEqual(result.context, ctx)
    assert.deepEqual(result.context.loaded_modules, {})
    assert.equal(result.context.load_module('thermocyclerModuleV2', 'B1'), module)
    assert.equal(result.context.load_instrument('flex_1channel_50', 'left'), tool)
    assert.equal(module.lid_position, 'closed')
  }
  assert.throws(() => ctx.load_instrument('flex_8channel_50', 'right'), { name: 'InstrumentNotLoadedError' })
  assert.equal(flex.assembly, machine)
  // A change made separately in the configuration UI must be seen on recheck.
  flex.engine.reconcile(flex.prepare({ kind: 'usb', slot: 'B1', port: 4 }))
  assert.equal((await flex.prepareRun(target)).changes[0].kind, 'usb')
  flex.engine.reconcile(flex.prepare({ kind: 'usb', slot: 'B1', port: 3 }))
  assert.equal((await flex.prepareRun(target)).ready, true)
  await assert.rejects(flex.prepareRun(target, 'simulate', machine), { name: 'StaleLayout' })
  await flex.prepareRun({ positions: {} }, 'simulate')
  assert.equal(module.valid, false)
  assert.deepEqual(ctx.loaded_modules, {})
  assert.deepEqual(ctx.loaded_instruments, {})
})

test('a projected device requires a real commit and rejects concurrent or failed requests', async () => {
  let blocked = true
  const device = new Flex(
    {},
    {
      blocked: () => blocked,
      changed() {},
      begin() {
        throw Error('Unexpected animation')
      },
    },
  )
  const initial = device.assembly
  await assert.rejects(device.prepareRun(target), { name: 'DeviceBusy' })
  blocked = false
  await assert.rejects(device.prepareRun(target, 'simulate'), { name: 'LayoutNotApplied' })
  device.bindLayoutCommit(async () => true)
  await assert.rejects(device.prepareRun(target, 'simulate'), { name: 'LayoutNotApplied' })
  assert.equal(device.assembly, initial)
  let release
  const gate = new Promise((done) => {
    release = done
  })
  let commits = 0
  device.bindLayoutCommit(async (actual, next) => {
    assert.equal(actual, initial)
    commits++
    await gate
    device.engine.reconcile(next)
    return true
  })
  const result = device.prepareRun(target, 'simulate')
  await assert.rejects(device.prepareRun(target, 'simulate'), { name: 'DeviceBusy' })
  assert.equal(device.assembly, initial)
  assert.equal(commits, 1)
  release()
  assert.equal((await result).ready, true)
  assert.equal((await device.prepareRun(target)).ready, true)
  assert.equal(commits, 1)
})

test('two same-model modules keep their instance state when only their USB assignments change', async () => {
  const flex = new Flex()
  const positions = { C1: 'heaterShakerModuleV1', D1: 'heaterShakerModuleV1' }
  const { context } = await flex.prepareRun(hardwareTarget(positions, { C1: 1, D1: 2 }), 'simulate')
  const first = context.load_module(positions.C1, 'C1')
  const second = context.load_module(positions.D1, 'D1')
  await first.open_labware_latch()
  const swapped = hardwareTarget(positions, { C1: 2, D1: 1 })
  assert.equal((await flex.prepareRun(swapped)).ready, false)
  const prepared = await flex.prepareRun(swapped, 'simulate')
  assert.equal(prepared.context.load_module(positions.C1, 'C1'), first)
  assert.equal(prepared.context.load_module(positions.D1, 'D1'), second)
  assert.deepEqual([first.usbPort, second.usbPort], [2, 1])
  assert.equal(first.labware_latch_status, 'idle_open')
  assert.equal(second.labware_latch_status, 'idle_unknown')
})
