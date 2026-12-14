import assert from 'node:assert/strict'
import test from 'node:test'
import {
  availableUsbPorts,
  branch,
  change,
  deck,
  reservedBy,
  serialize,
} from '../src/flex/runtime/assembly.ts'
import { installParts, installTarget, planInstall } from '../src/flex/runtime/install.ts'
import { planWiring } from '../src/bench/wiring.ts'

const empty = () => change({}, { kind: 'preset', name: 'empty' })
const set = (s, slot, part) => change(s, { kind: 'set', slot, part })
const connects = (part) =>
  ['temperature', 'shaker', 'reader', 'cycler'].includes(part) || part.startsWith('stacker')
function install(s, slot, part, port) {
  const flow = planInstall(s, slot, 'install', part)
  if (!connects(part)) {
    assert.equal(flow.skip().step, 'done')
    assert.equal(flow.choose(1), false)
  } else {
    assert.equal(flow.skip().step, 'choose')
    assert.equal(flow.choose(port), true)
    flow.skip()
  }
  return change(s, flow.finish(s))
}

test('all empty positions accept the expected hardware and the reciprocal removal', () => {
  const s = empty()
  for (const part of installParts) {
    const allowed = deck.filter((slot) => installTarget(s, slot, part, 'install'))
    const expected =
      part === 'cycler'
        ? ['A1', 'B1']
        : part.startsWith('vacuum')
          ? ['A3', 'B3']
          : /chute/i.test(part)
            ? ['D3']
            : part === 'magnetic'
              ? deck.filter((slot) => slot[1] !== '4')
              : ['temperature', 'shaker', 'trash'].includes(part)
                ? deck.filter((slot) => ['1', '3'].includes(slot[1]))
                : ['A3', 'B3', 'C3', 'D3']
    assert.deepEqual(allowed, expected)
    for (const position of allowed) {
      const key = part === 'cycler' ? 'B1' : part.startsWith('vacuum') ? 'A3' : position
      const active = install(s, position, part, 7)
      assert.equal(active[key].part, part)
      assert.equal(active[key].usbPort, connects(part) ? 7 : undefined)
      assert.equal(installTarget(active, position, part, 'install'), undefined)
      const remove = planInstall(active, position, 'remove')
      assert.equal(remove.slot, key)
      assert.equal(remove.skip().progress, 0)
      assert.deepEqual(change(active, remove.finish(active)), s)
    }
  }
})

test('the passive block never selects or reserves USB, including after restore', () => {
  const s = install(empty(), 'D3', 'shaker', 3)
  const run = planInstall(s, 'C2', 'install', 'magnetic')
  assert.equal(run.pose().motion, 'align')
  assert.equal(run.ports.length, 0)
  assert.equal(run.advance(1220).motion, 'seat')
  assert.equal(run.advance(1500).step, 'done')
  assert.equal(run.pose().insertion, 0)
  assert.equal(run.choose(4), false)
  const withBlock = change(s, run.finish(s))
  assert.ok(!Object.hasOwn(withBlock.C2, 'usbPort'))
  assert.deepEqual(planWiring(withBlock), planWiring(s))
  assert.deepEqual(availableUsbPorts(withBlock), availableUsbPorts(s))
  const next = change({}, { kind: 'restore', value: serialize(withBlock) })
  assert.deepEqual(next, withBlock)
  const reverse = planInstall(next, 'C2', 'remove')
  assert.equal(reverse.pose().motion, 'seat')
  assert.equal(reverse.pose().progress, 1)
  reverse.skip()
  assert.equal(reverse.pose().motion, 'align')
  assert.deepEqual(change(next, reverse.finish(next)), s)
})

test('both halves of the cycler have one identity, one USB and no implicit eviction', () => {
  for (const seat of ['A1', 'B1']) {
    const occupied = set(empty(), seat, 'rack')
    for (const other of ['A1', 'B1']) assert.throws(() => planInstall(occupied, other, 'install', 'cycler'))
  }
  const s = empty()
  const flow = planInstall(s, 'A1', 'install', 'cycler')
  assert.equal(flow.slot, 'B1')
  flow.advance(1e6)
  assert.equal(flow.pose().step, 'choose')
  assert.deepEqual(s, {})
  assert.throws(() => flow.finish(s))
  flow.choose(4)
  flow.skip()
  assert.throws(() => flow.finish(set(s, 'A1', 'rack')))
  const result = change(s, flow.finish(s))
  assert.equal(reservedBy(result, 'A1'), 'B1')
  assert.equal(result.B1.usbPort, 4)
  assert.deepEqual(Object.keys(result), ['B1'])
  assert.deepEqual(branch(result, 'B1'), ['B1'])
  for (const part of installParts) {
    for (const slot of ['A1', 'B1']) assert.equal(installTarget(result, slot, part, 'install'), undefined)
  }
  assert.throws(() => planInstall(result, 'B1', 'remove', 'temperature'))
  const remove = planInstall(result, 'A1', 'remove', 'cycler')
  assert.equal(remove.pose().port, 4)
  assert.equal(remove.pose().insertion, 1)
  remove.skip()
  assert.deepEqual(change(result, remove.finish(result)), {})
})

test('a mixed deck preserves existing hardware identities and hand-selected ports', () => {
  let s = empty()
  for (const [pos, part, port] of [
    ['B1', 'cycler', 8],
    ['C1', 'temperature', 6],
    ['B2', 'magnetic'],
    ['C3', 'shaker', 2],
    ['D1', 'shaker', 3],
  ]) {
    const next = install(s, pos, part, port)
    for (const key of Object.keys(s)) assert.equal(s[key], next[key])
    s = next
  }
  assert.deepEqual(availableUsbPorts(s), [1, 4, 5, 7])
  const roundTrip = change({}, { kind: 'restore', value: serialize(s) })
  assert.deepEqual(roundTrip, s)
  const more = planInstall(s, 'D3', 'install', 'shaker')
  more.skip()
  for (const busy of [8, 6, 2, 3]) assert.equal(more.choose(busy), false)
  assert.equal(more.choose(5), true)
  more.skip()
  const after = change(s, more.finish(s))
  assert.deepEqual(availableUsbPorts(after), [1, 4, 7])
  assert.throws(() => planInstall(after, 'D3+', 'install', 'magnetic'))
  assert.throws(() => planInstall(s, 'C1', 'remove', 'reader'))
})
