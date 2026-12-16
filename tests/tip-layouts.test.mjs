import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { hardwareRequirements } from '../src/flex/runtime/runSetup.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { planTip } from '../src/flex/motion/tip.ts'
const end = {
  SingleA1: 'H12',
  SingleH1: 'A12',
  SingleA12: 'H1',
  SingleH12: 'A1',
  Column1: 'A12',
  Column12: 'A1',
  RowA: 'H1',
  RowH: 'A1',
  Full: 'A1',
}
function setup(part, layout, extra = {}) {
  const d = new Devices(),
    adapter = part.startsWith('head') && layout === 'Full',
    slot = adapter ? 'C2+' : 'C2'
  for (const [s, p] of Object.entries({
    left: part,
    ...(adapter ? { C2: 'adapter' } : {}),
    [slot]: 'plain-50ul',
    ...extra,
  }))
    d.reconcile(change(d.assembly, { kind: 'set', slot: s, part: p }))
  const t = d.at('left'),
    sel = t.definition.nozzleLayouts[layout],
    partial = layout.startsWith('H1to')
  const well = partial ? 'ABCDEFGH'[sel.length - 1] + '1' : end[layout],
    nozzle = partial ? 'H1' : sel[0]
  const plan = (pick = true) => planTip(d, t.id, slot, well, nozzle, pick, layout)
  return { d, slot, t, well, nozzle, sel, plan }
}

test('each registered visual layout is a single attachment transaction with stable physical identities', async () => {
  let checked = 0
  for (const part of ['single50', 'single1000', 'eight50', 'eight1000', 'head200', 'head1000']) {
    const first = part.startsWith('single') ? 'SingleA1' : 'Full'
    for (const layout in setup(part, first).t.definition.nozzleLayouts) {
      const { d, slot, well, nozzle, sel } = setup(part, layout)
      const flex = new Flex(d.assembly)
      const { session } = await flex.prepareRun(hardwareRequirements(flex.assembly))
      const ctx = session.start()
      const tool = ctx.load_instrument(flex.pipettes.left.model, 'left')
      const rack = ctx.load_labware('plain-50ul', slot)
      const before = rack.wells().map((w) => w.tip)
      const origin = rack.wells_by_name()[well]
      await tool.pick_up_tip(origin, { layout })
      assert.equal(tool.active_channels, sel.length)
      assert.equal(tool.current_tip_source_well(), origin)
      const held = before.filter((t) => !t.origin.has_tip)
      assert.deepEqual(new Set(held.map((t) => t.nozzle)), new Set(sel))
      assert.equal(before[origin.index].nozzle, nozzle)
      assert.equal(held.length, sel.length)
      assert.ok(held.every((t) => t.parent.id === tool.id))
      await tool.return_tip()
      assert.equal(tool.has_tip, false)
      for (const tip of before) assert.equal(tip.origin.tip, tip)
      await session.finish()
      checked++
    }
  }
  assert.equal(checked, 36) // The larger 96-channel model has no RowA or RowH registration.
})

test('missing member at commit cannot leave a partly occupied group', () => {
  const { d, t, plan } = setup('eight50', 'Full', { right: 'single50' })
  const p = plan(),
    last = p.matches.at(-1).tip
  d.spatial.attachTip(last, d.at('right'), 'A1')
  assert.throws(() => p.commit(), /Unavailable tip/)
  assert.equal(d.spatial.heldTips(t).length, 0)
  assert.ok(p.matches.slice(0, -1).every(({ tip }) => tip.origin.tip === tip))
  d.spatial.returnTip(last)
  p.commit()
  assert.throws(() => d.spatial.returnTip(last), /Changed attachment group/)
  assert.equal(d.spatial.heldTips(t).length, 8)
  plan(false).commit()
  assert.equal(d.spatial.heldTips(t).length, 0)
})

test('unsupported layouts, occupied adjacent seats and wrong supports fail before movement', () => {
  const { d, t, slot } = setup('head200', 'SingleA1')
  const pick = (layout, nozzle = 'A1') => planTip(d, t.id, slot, 'A1', nozzle, true, layout)
  assert.throws(() => pick('RowA'), { name: 'BlockedNozzleLayout' })
  assert.throws(() => pick('SingleA1', 'H1'), { name: 'InactiveNozzle' })
  assert.throws(() => pick('constructor'), { name: 'UnknownNozzleLayout' })
  const a = setup('head200', 'Full')
  assert.throws(() => planTip(a.d, a.t.id, a.slot, 'H12', 'A1', true, 'SingleA1'), {
    name: 'UnexpectedTipRackAdapter',
  })
  assert.equal(d.spatial.heldTips(t).length, 0)
})
