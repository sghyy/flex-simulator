import assert from 'node:assert/strict'
import { test } from 'node:test'
import { change, create, serialize } from '../src/flex/runtime/assembly.ts'
import {
  catalogue,
  destinations,
  project,
  removable,
  restoreSnapshot,
  sample,
  saveSnapshot,
  transact,
} from '../src/bench/stock.ts'

const empty = () => ({ state: {}, stock: [] })
const lab = (snapshot, command) => transact(snapshot, 'lab', command)
const queue = (count) => Array.from({ length: count }, (_, i) => ({ item: create('rack'), number: i + 1 }))

function view(snapshot, room = 'lab') {
  const { placed, hidden } = project(snapshot.stock, room)
  const all = [...placed.map((p) => p.entry), ...hidden]
  assert.equal(all.length, snapshot.stock.length)
  assert.equal(new Set(all.map((e) => e.item.id)).size, all.length)
  assert.ok(all.every((entry) => snapshot.stock.includes(entry)))
  return { ...Object.fromEntries(placed.map((p) => [p.spot.id, p.entry])), hidden }
}

test('20 件待交接物品按场景容量显示，换回实验室恢复原位置和实例', () => {
  const initial = sample()
  const original = structuredClone(initial)
  const pending = initial.stock.filter((e) => !e.pin)
  assert.equal(pending.length, 20)
  const large = view(initial)
  assert.equal(large.a, pending[0])
  assert.equal(large.b, pending[1])
  assert.deepEqual(large.hidden, pending.slice(2))
  const small = view(initial, 'show')
  assert.equal(small.a, large.a)
  assert.equal(small.b, undefined)
  assert.equal(small.p1, large.p1)
  assert.ok(small.hidden.includes(large.p2) && small.hidden.includes(large.p3))
  assert.deepEqual(
    small.hidden.filter((e) => !e.pin),
    pending.slice(1),
  )
  assert.deepEqual(view(initial), large)
  assert.deepEqual(initial, original)
})

test('展示预设给所有图鉴候选保留 C2 和 D2，先装件再交接时各自的位置和身份不串用', () => {
  const start = lab(empty(), { kind: 'sample' })
  for (const part of catalogue) {
    const choices = destinations(start.state, part)
    assert.ok(choices.includes('C2') && choices.includes('D2'), part)
  }
  const { p1, a, b } = view(start)
  const taken = lab(start, { kind: 'take', id: p1.item.id, slot: 'C2' })
  assert.equal(view(taken).p1, undefined)
  assert.equal(view(taken).a, a)
  assert.equal(taken.state.C2, p1.item)
  const next = transact(taken, 'show', { kind: 'take', id: a.item.id, slot: 'D2' })
  assert.equal(next.state.C2, p1.item)
  assert.equal(next.state.D2, a.item)
  assert.equal(view(next, 'show').a, b)
  assert.equal(view(next).a, b)
  assert.equal(view(next).hidden.length, 17)
})

test('手工固定在交接区的物件优先，调整队列或切换房间不会替换它', () => {
  const manual = lab(empty(), { kind: 'supply', part: 'rack', spot: 'a' })
  const pending = queue(3)
  const start = { ...manual, stock: [...manual.stock, ...pending] }
  const next = lab(start, { kind: 'first', id: pending[2].item.id })
  assert.equal(view(start).b, pending[0])
  assert.equal(view(next).a, manual.stock[0])
  assert.equal(view(next).b, pending[2])
  assert.deepEqual(view(next).hidden, pending.slice(0, 2))
  const show = view(next, 'show')
  assert.equal(show.a, manual.stock[0])
  assert.deepEqual(show.hidden, [pending[2], pending[0], pending[1]])
  const released = lab(next, { kind: 'return', id: manual.stock[0].item.id })
  assert.equal(view(released).a, pending[2])
  assert.equal(view(released).b, pending[0])
})

test('同型号交接件逐一补位，优先取件、送入甲板和队列清空均保留正确身份', () => {
  const entries = queue(3)
  let current = lab({ state: {}, stock: entries }, { kind: 'first', id: entries[2].item.id })
  const order = [entries[2], entries[0], entries[1]]
  for (const [i, slot] of ['A1', 'B1', 'C1'].entries()) {
    const before = current
    const { item } = order[i]
    assert.equal(view(before).a, order[i])
    current = lab(before, { kind: 'take', id: item.id, slot })
    assert.equal(current.state[slot], item)
    assert.equal(view(current).a, order[i + 1])
    assert.equal(view(current).b, order[i + 2])
    assert.ok(!current.stock.some((e) => e.item.id === item.id))
    assert.equal(before.state[slot], undefined)
    assert.equal(view(before).a, order[i])
  }
  assert.deepEqual(project(current.stock, 'lab'), { placed: [], hidden: [] })
  assert.deepEqual(project(current.stock, 'show'), { placed: [], hidden: [] })
})

test('从部件库领取两个相同型号，安装或退回其中一件不影响另一件', () => {
  const one = lab(empty(), { kind: 'supply', part: 'covered', spot: 'p1' })
  const two = lab(one, { kind: 'supply', part: 'covered', spot: 'p2' })
  const { p1, p2 } = view(two)
  assert.notEqual(p1.item.id, p2.item.id)
  const taken = lab(two, { kind: 'take', id: p2.item.id, slot: 'D2' })
  assert.equal(taken.state.D2, p2.item)
  assert.equal(view(taken).p1, p1)
  assert.equal(view(taken).p2, undefined)
  const returned = lab(taken, { kind: 'return', id: p1.item.id })
  assert.equal(returned.state.D2, p2.item)
  assert.deepEqual(returned.stock, [])
})

test('同一实例从甲板取回桌面再装入兼容子层，不能拆掉带盖的底座', () => {
  const state = change(change({}, { kind: 'set', slot: 'C2', part: 'rack' }), {
    kind: 'set',
    slot: 'D2',
    part: 'adapter',
  })
  const removed = lab({ state, stock: [] }, { kind: 'retrieve', slot: 'C2', spot: 'p1' })
  assert.equal(removed.state.C2, undefined)
  assert.equal(view(removed).p1.item, state.C2)
  assert.ok(destinations(removed.state, 'rack').includes('D2+'))
  const installed = lab(removed, { kind: 'take', id: state.C2.id, slot: 'D2+' })
  assert.equal(installed.state.D2, state.D2)
  assert.equal(installed.state['D2+'], state.C2)
  assert.deepEqual(installed.stock, [])
  assert.deepEqual(removable(installed.state), ['D2+'])
  const capped = { state: change(installed.state, { kind: 'set', slot: 'D2++', part: 'lid' }), stock: [] }
  assert.deepEqual(removable(capped.state), [])
  assert.throws(() => lab(capped, { kind: 'retrieve', slot: 'D2+', spot: 'p2' }))
  assert.equal(capped.state['D2+'], state.C2)
  assert.equal(capped.state['D2++'].part, 'lid')
})

test('已被设备保留的位置和不可用扩展位均不会成为摆放目标', () => {
  const state = change({}, { kind: 'set', slot: 'B1', part: 'cycler' })
  const targets = destinations(state, 'rack')
  assert.ok(!targets.includes('A1') && !targets.includes('B1') && !targets.includes('C4'))
  const withStaging = change(state, { kind: 'set', slot: 'C3', part: 'staging' })
  assert.ok(destinations(withStaging, 'rack').includes('C4'))
  const start = lab({ state: withStaging, stock: [] }, { kind: 'supply', part: 'rack', spot: 'p1' })
  const { item } = view(start).p1
  const installed = lab(start, { kind: 'take', id: item.id, slot: 'C4' })
  assert.equal(installed.state.C4, item)
  const back = lab(installed, { kind: 'retrieve', slot: 'C4', spot: 'p2' })
  assert.equal(view(back).p2.item, item)
  assert.equal(back.state.C3, withStaging.C3)
})

test('越过待取队列、覆盖已有物件和其他无效操作失败后保留原状态', () => {
  const start = sample()
  const { p1, p2, a, hidden } = view(start)
  const original = structuredClone(start)
  for (const command of [
    { kind: 'take', id: hidden[0].item.id, slot: 'D2' },
    { kind: 'take', id: 'missing', slot: 'D2' },
    { kind: 'take', id: p1.item.id, slot: 'left' },
    { kind: 'take', id: a.item.id, slot: 'A1' },
    { kind: 'return', id: a.item.id },
    { kind: 'first', id: p1.item.id },
    { kind: 'supply', part: 'covered', spot: 'p1' },
    { kind: 'supply', part: 'rack', spot: 'wide' },
    { kind: 'retrieve', slot: 'C1', spot: 'a' },
  ]) {
    assert.throws(() => lab(start, command))
    assert.deepEqual(start, original)
  }
  assert.throws(() => transact(start, 'show', { kind: 'take', id: p2.item.id, slot: 'D2' }))
  assert.throws(() => lab(empty(), { kind: 'supply', part: 'not-in-catalogue', spot: 'p1' }))
  assert.throws(() => lab(empty(), { kind: 'retrieve', slot: 'C1', spot: 'p1' }))
  assert.deepEqual(start, original)
})

test('装入命令拒绝重复身份，即使另一个安装位可用', () => {
  const item = create('rack')
  const state = change({}, { kind: 'install', slot: 'D1', item })
  assert.throws(() => change(state, { kind: 'install', slot: 'D2', item: { ...item } }))
  assert.throws(() => change(state, { kind: 'install', slot: 'D1', item: create('rack') }))
  assert.equal(state.D1, item)
  assert.equal(state.D2, undefined)
})

test('读写旧装配存档保持格式，带工作台存档保留固定位置和完整队列顺序', () => {
  const initial = sample()
  const legacy = serialize(initial.state)
  const old = restoreSnapshot(legacy)
  assert.deepEqual(old.stock, [])
  assert.equal(saveSnapshot(old), legacy)
  const next = lab(initial, { kind: 'first', id: view(initial).hidden.at(-1).item.id })
  const saved = saveSnapshot(next)
  const restored = restoreSnapshot(saved)
  assert.equal(saveSnapshot(restored), saved)
  assert.equal(view(restored, 'show').a.number, view(next).a.number)
  assert.equal(view(restored).p2.item.part, view(next).p2.item.part)
  assert.equal(view(restored).hidden.length, 18)
  const items = [...Object.values(restored.state), ...restored.stock.map((e) => e.item)]
  assert.equal(new Set(items.map((e) => e.id)).size, items.length)
})

test('导入拒绝未知版本、未知部件、非法位置、重复或无效交接编号', () => {
  const file = JSON.parse(serialize({}))
  const part = catalogue[0]
  const pin = { part, pin: 'p1' }
  const pending = { part, number: 1 }
  for (const bench of [
    null,
    {},
    { version: 2, entries: [] },
    { version: 1, entries: {} },
    ...[
      [null],
      [{ part }],
      [{ part: 'unknown', pin: 'p1' }],
      [{ part, pin: 'wide' }],
      [pin, pin],
      [pending, pending],
      [{ ...pending, pin: 'p1' }],
      ...[0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1].map((number) => [{ part, number }]),
    ].map((entries) => ({ version: 1, entries })),
  ]) {
    assert.throws(() => restoreSnapshot(JSON.stringify({ ...file, bench })))
  }
  assert.throws(() => restoreSnapshot('{'))
  assert.throws(() => restoreSnapshot(JSON.stringify({ ...file, positions: { A1: 'bogus' } })))
})
