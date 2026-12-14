import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  availableUsbPorts,
  change,
  deck,
  serialize,
  reservedBy,
  usbPort,
} from '../src/flex/runtime/assembly.ts'
import { installParts, installTarget, planInstall, replacement } from '../src/flex/runtime/install.ts'
import { planWiring } from '../src/bench/wiring.ts'

const set = (state, slot, part) => change(state, { kind: 'set', slot, part })
const restore = (value) => change({}, { kind: 'restore', value })
function finish(state, flow, port) {
  const pose = flow.skip()
  if (pose.step === 'choose') {
    assert.ok(flow.choose(port))
    assert.equal(flow.skip().step, 'done')
  } else assert.equal(port, undefined)
  return change(state, flow.finish(state))
}
function trace(flow) {
  const steps = []
  for (let t = 0; t < 1200; t++) {
    const { step, leg } = flow.pose()
    const stage = leg + ' ' + step
    if (stage !== steps.at(-1)) steps.push(stage)
    if (step === 'choose' || step === 'done') return steps
    flow.advance(100)
  }
  assert.fail('Timeline did not reach a decision')
}

test('direct carrier exchange reuses the cutout and commits once after USB selection', () => {
  const state = set(set({}, 'C1', 'temperature'), 'C3', 'reader')
  const previous = serialize(state)
  assert.equal(installTarget(state, 'C1', 'shaker', 'install'), undefined)
  assert.equal(installTarget(state, 'C1', 'shaker', 'replace'), 'C1')
  assert.equal(replacement(state, 'C1', 'temperature'), undefined)
  assert.equal(replacement({}, 'C1', 'temperature'), undefined)
  const flow = planInstall(state, 'C1', 'replace', 'shaker')
  assert.deepEqual(
    flow.legs.map((l) => l.shared),
    [['C1'], ['C1']],
  )
  assert.equal(flow.pose().port, state.C1.usbPort)
  assert.deepEqual(trace(flow), [
    '0 plug',
    '0 tighten',
    '0 seat',
    '0 connect',
    '0 align',
    '1 align',
    '1 connect',
    '1 seat',
    '1 tighten',
    '1 choose',
  ])
  assert.equal(flow.pose().port, undefined)
  assert.equal(flow.choose(state.C3.usbPort), false)
  assert.throws(() => flow.finish(state))
  assert.equal(serialize(state), previous)
  const next = finish(state, flow, state.C1.usbPort)
  assert.equal(next.C1.part, 'shaker')
  assert.equal(next.C1.usbPort, state.C1.usbPort)
  assert.notEqual(next.C1.id, state.C1.id)
  assert.equal(next.C3, state.C3)
  assert.deepEqual(restore(serialize(next)), next)
  assert.equal(serialize(state), previous)
  const command = flow.finish(state)
  assert.throws(() => flow.finish({ ...state }))
  assert.throws(() => change(next, command))
  assert.throws(() => change(state, { ...command, removed: ['C1', 'C3'] }))
  assert.throws(() => change(state, { ...command, removed: [] }))
  assert.throws(() => change(state, { ...command, item: state.C3 }))
  assert.throws(() => change(state, { ...command, item: { ...command.item, usbPort: undefined } }), /USB/)
})

test('two old modules and an incompatible child become one cycler, then A1 can be recovered alone', () => {
  const initial = set(
    set(set({}, 'A1', 'temperature'), 'A1+', 'opentrons_96_well_aluminum_block'),
    'B1',
    'shaker',
  )
  const flow = planInstall(initial, 'A1', 'replace', 'cycler')
  assert.deepEqual(flow.removed, ['A1', 'A1+', 'B1'])
  assert.deepEqual(
    flow.legs.map((l) => [l.slot, l.shared]),
    [
      ['A1', ['A1']],
      ['B1', ['B1']],
      ['B1', ['A1', 'B1']],
    ],
  )
  assert.deepEqual(
    trace(flow).filter((v) => /lift|loosen/.test(v)),
    ['2 loosen', '2 lift'],
  )
  assert.equal(flow.ports.length, 8)
  const combined = finish(initial, flow, 1)
  assert.equal(reservedBy(combined, 'A1'), 'B1')
  assert.deepEqual(Object.keys(combined), ['B1'])
  const split = planInstall(combined, 'A1', 'replace', 'temperature')
  assert.deepEqual(split.removed, ['B1'])
  assert.deepEqual(
    split.legs.map((l) => l.shared),
    [['A1'], ['A1']],
  )
  assert.deepEqual(
    trace(split).filter((v) => /lift|loosen/.test(v)),
    ['0 lift', '0 loosen'],
  )
  const single = finish(combined, split, 1)
  assert.equal(single.A1.part, 'temperature')
  assert.equal(single.B1, undefined)
})

test('a passive block needs its own plate, a bare rack needs no fictitious module removal', () => {
  const state = set(set({}, 'D1', 'adapter'), 'D1+', 'plain-50ul')
  const flow = planInstall(state, 'D1', 'replace', 'magnetic')
  assert.deepEqual(flow.removed, ['D1', 'D1+'])
  assert.deepEqual(trace(flow), ['0 align', '0 seat', '0 done'])
  const block = finish(state, flow)
  assert.equal(block.D1.usbPort, undefined)
  const add = planInstall(block, 'D1', 'replace', 'shaker')
  assert.deepEqual(
    trace(add).filter((v) => /lift|loosen/.test(v)),
    ['1 loosen', '1 lift'],
  )
  const active = finish(block, add, 4)
  const drop = planInstall(active, 'D1', 'replace', 'magnetic')
  assert.deepEqual(
    trace(drop).filter((v) => /lift|loosen/.test(v)),
    ['0 lift', '0 loosen'],
  )
  assert.equal(availableUsbPorts(finish(active, drop)).length, 8)
})

test('fourth-column and upper-level identities are retained only when compatible', () => {
  let state = set({}, 'D3', 'staging')
  for (const [s, p] of [
    ['D3+', 'rack'],
    ['D3++', 'lid'],
    ['D4', 'plain-50ul'],
    ['D4+', 'lid'],
  ])
    state = set(state, s, p)
  const first = planInstall(state, 'D3', 'replace', 'stacker')
  assert.deepEqual(first.removed, ['D3'])
  assert.deepEqual(first.retained, ['D3+', 'D3++', 'D4', 'D4+'])
  const stack = finish(state, first, 5)
  for (const k of first.retained) assert.equal(stack[k], state[k])
  const second = planInstall(stack, 'D3', 'replace', 'stackerMagnetic')
  assert.deepEqual(second.removed, ['D3', 'D3+', 'D3++'])
  assert.deepEqual(second.retained, ['D4', 'D4+'])
  const magnet = finish(stack, second)
  assert.equal(magnet.D3.id, stack.D3.id)
  assert.equal(magnet.D4, state.D4)
  assert.equal(magnet['D4+'], state['D4+'])
  const last = planInstall(magnet, 'D3', 'replace', 'reader')
  assert.deepEqual(last.removed, ['D3', 'D4', 'D4+'])
  const reader = finish(magnet, last, 5)
  assert.deepEqual(Object.keys(reader), ['D3'])
})

test('a vacuum module reserves B3 without suppressing the separate B3 plate', () => {
  const state = set(set({}, 'A3', 'stacker'), 'B3', 'reader')
  assert.throws(() => planInstall(state, 'A3', 'install', 'vacuum'))
  const flow = planInstall(state, 'B3', 'replace', 'vacuumShort')
  assert.equal(flow.slot, 'A3')
  assert.deepEqual(flow.removed, ['A3', 'B3'])
  assert.deepEqual(
    flow.legs.map((l) => l.shared),
    [['A3'], [], ['A3']],
  )
  assert.deepEqual(
    trace(flow).filter((v) => /lift|loosen/.test(v)),
    ['1 lift', '1 loosen'],
  )
  const vacuum = finish(state, flow)
  assert.equal(reservedBy(vacuum, 'B3'), 'A3')
  assert.equal(availableUsbPorts(vacuum).length, 8)
  const split = planInstall(vacuum, 'B3', 'replace', 'reader')
  assert.deepEqual(split.removed, ['A3'])
  assert.deepEqual(
    split.legs.map((l) => l.shared),
    [[], []],
  )
  assert.deepEqual(Object.keys(finish(vacuum, split, 7)), ['B3'])
  assert.throws(() => planInstall({}, 'A3', 'install', 'vacuumSpacerTall'))
  const old = set({}, 'A3', 'vacuumSpacerTall')
  assert.equal(planInstall(old, 'B3', 'remove').slot, 'A3')
  assert.equal(finish(old, planInstall(old, 'A3', 'replace', 'vacuum')).A3.part, 'vacuum')
})

test('accessory changes skip all base operations and retain the carrier, port and wiring', () => {
  for (const [slot, base, add] of [
    ['A3', 'vacuum', 'vacuumTall'],
    ['B3', 'stacker', 'stackerMagnetic'],
    ['C3', 'staging', 'stagingMagnetic'],
    ['D3', 'chute', 'chuteCovered'],
    ['D3', 'stackerChute', 'stackerChuteCovered'],
    ['D3', 'chuteStaging', 'chuteStagingCovered'],
  ]) {
    const original = set({}, slot, base)
    const attach = planInstall(original, slot, 'replace', add)
    assert.equal(attach.legs[0].accessoryOnly, true)
    assert.deepEqual(trace(attach), ['0 align', '0 seat', '0 done'])
    const fitted = finish(original, attach)
    assert.equal(fitted[slot].id, original[slot].id)
    assert.deepEqual(planWiring(fitted), planWiring(original))
    const detach = planInstall(fitted, slot, 'replace', base)
    assert.deepEqual(trace(detach), ['0 seat', '0 align', '0 done'])
    assert.equal(detach.pose().motion, 'align')
    assert.equal(detach.pose().progress, 0)
    assert.deepEqual(finish(fitted, detach), original)
  }
  const tall = set({}, 'A3', 'vacuumTall')
  const frame = planInstall(tall, 'A3', 'replace', 'vacuumShort')
  assert.deepEqual(trace(frame), ['0 seat', '0 align', '1 align', '1 seat', '1 done'])
  assert.equal(finish(tall, frame).A3.id, tall.A3.id)
})

test('hub stays at its selected port through new towers, removal and restore, even when all USB are busy', () => {
  let state = {}
  for (const [i, slot] of ['A1', 'B1', 'C1', 'D1', 'A3', 'B3', 'C3', 'D3'].entries())
    state = finish(state, planInstall(state, slot, 'install', 'temperature'), i + 1)
  const first = planInstall(state, 'D3', 'replace', 'stacker')
  assert.deepEqual(first.ports, [8])
  state = finish(state, first, 8)
  for (const slot of ['A3', 'B3', 'C3']) {
    const flow = planInstall(state, slot, 'replace', 'stacker')
    assert.deepEqual(flow.ports, [])
    assert.equal(flow.legs.at(-1).plug, false)
    state = finish(state, flow)
    assert.equal(usbPort(state, slot), 8)
    assert.equal(usbPort(state, 'D3'), 8)
  }
  state = restore(serialize(state))
  assert.equal(planWiring(state).stacks.length, 4)
  state = set(state, 'A3', null)
  assert.equal(usbPort(state, 'D3'), 8)
  for (const slot of ['B3', 'C3', 'D3']) {
    const flow = planInstall(state, slot, 'remove')
    assert.equal(flow.legs[0].plug, slot === 'D3')
    state = finish(state, flow)
    assert.equal(availableUsbPorts(state).includes(8), slot === 'D3')
  }
})

test('all allowed occupied positions can exchange to every other supported carrier and round-trip', () => {
  let count = 0
  for (const position of deck) {
    const allowed = installParts.filter((part) => installTarget({}, position, part, 'install'))
    for (const old of allowed) {
      const state = set({}, position, old)
      for (const part of allowed) {
        if (part === old) continue
        const flow = planInstall(state, position, 'replace', part)
        assert.equal(installTarget(state, position, part, 'install'), undefined)
        const next = finish(state, flow, flow.ports[0])
        assert.equal(next[flow.slot].part, part, [position, old, part].join(' '))
        assert.deepEqual(restore(serialize(next)), next)
        assert.equal(Object.keys(next).length, 1)
        count++
      }
    }
  }
  assert.equal(count, 610)
})

test('prepared installation and removal are tied to the assembly on which they were confirmed', () => {
  const state = {}
  const attach = planInstall(state, 'D3', 'install', 'staging')
  const next = finish(state, attach)
  assert.throws(() => change(set(state, 'D1', 'rack'), attach.finish(state)))
  const detach = planInstall(next, 'D3', 'remove')
  detach.skip()
  const remove = detach.finish(next)
  const edited = set(next, 'D4', 'rack')
  assert.throws(() => change(edited, remove))
  assert.equal(edited.D4.part, 'rack')
})
