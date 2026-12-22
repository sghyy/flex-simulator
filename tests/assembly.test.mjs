import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  openingAssembly,
  slots,
  options,
  change,
  serialize,
  deck,
  wares,
  primary,
  presets,
  localMm,
  hardware,
  heads,
  tips,
} from '../src/flex/runtime/assembly.ts'

const set = (state, slot, part) => change(state, { kind: 'set', slot, part })
const move = (state, from, to) => change(state, { kind: 'move', from, to })
const showcase = () => change({}, { kind: 'preset', name: 'showcase' })

test('工具、机顶、12 个切口和 4 个条件开放的扩展位置', () => {
  assert.deepEqual(slots.slice(0, 4), ['left', 'right', 'extension', 'roof'])
  for (const slot of slots.slice(0, 2))
    assert.deepEqual(options(slot), ['single50', 'single1000', 'eight50', 'eight1000', 'head200', 'head1000'])
  assert.deepEqual(options('extension'), ['grip'])
  assert.deepEqual(options('roof'), ['hepa'])
  assert.equal(deck.length, 16)
  for (const slot of slots)
    for (const part of options(slot)) {
      const next = set({}, slot, part)
      assert.equal(next[primary(slot, part)].part, part)
    }
})
test('展示配置的各实例身份独立，恢复空载后原快照保持完整', () => {
  const scene = showcase()
  const records = Object.entries(scene)
  assert.deepEqual(Object.fromEntries(records.map(([slot, item]) => [slot, item.part])), {
    left: 'single1000',
    right: 'eight50',
    extension: 'grip',
    B1: 'rack',
    C2: 'covered',
    D1: 'adapter',
    D3: 'rack',
  })
  assert.equal(new Set(records.map(([, item]) => item.id)).size, records.length)
  assert.deepEqual(change(scene, { kind: 'preset', name: 'empty' }), {})
  assert.deepEqual(Object.entries(scene), records)
})

test('相同型号可独立安装，重复选择原型号不重建，明确更换只更新该位置', () => {
  const pair = set(set({}, 'left', 'single50'), 'right', 'single50')
  assert.notEqual(pair.left.id, pair.right.id)
  assert.equal(set(pair, 'left', 'single50'), pair)
  const replaced = set(pair, 'left', 'eight1000')
  assert.notEqual(replaced.left.id, pair.left.id)
  assert.equal(replaced.right, pair.right)
  assert.equal(pair.left.part, 'single50')
  const removed = set(replaced, 'right', null)
  assert.equal('right' in removed, false)
  assert.equal(set(removed, 'right', null), removed)
  assert.equal(move(removed, 'left', 'right').right, replaced.left)
})

test('移位保留实例并释放原位，丢弃候选快照等同于取消', () => {
  const initial = showcase()
  const before = structuredClone(initial)
  const candidate = move(initial, 'C2', 'A1')
  assert.equal(candidate.A1, initial.C2)
  assert.equal('C2' in candidate, false)
  assert.equal(candidate.left, initial.left)
  assert.deepEqual(initial, before)
  assert.equal(set(candidate, 'C2', 'adapter').C2.part, 'adapter')
})

test('拒绝覆盖占用位、移动空位及交叉类型装配，失败不改变原布局', () => {
  const initial = showcase()
  const before = structuredClone(initial)
  assert.throws(() => move(initial, 'B1', 'C2'), /占用/)
  assert.throws(() => move(initial, 'D3', 'D3'), /占用/)
  assert.throws(() => move(initial, 'A1', 'A2'), /没有可移动/)
  assert.throws(() => move(initial, 'left', 'A2'), /不兼容/)
  assert.throws(() => set(initial, 'extension', 'single50'), /不兼容/)
  assert.throws(() => set(initial, 'B1', 'grip'), /不兼容/)
  assert.deepEqual(initial, before)
})

test('不能通过无效位置、型号或未知命令创建配置', () => {
  for (const key of ['A4', '__proto__', 'constructor', '']) {
    assert.deepEqual(options(key), [])
    assert.throws(() => set({}, key, null), /位置/)
    assert.throws(() => move(showcase(), 'C2', key), /位置/)
  }
  assert.throws(() => set({}, 'A1', 'unknown'), /不兼容/)
  assert.throws(() => set({}, 'A1', undefined), /不兼容/)
  assert.throws(() => change({}, { kind: 'preset', name: 'other' }), /配置/)
  assert.throws(() => change({}, { kind: 'unknown' }), /操作/)
})
test('两种 96 通道头共用左右位，右入口指向左主位，单独夹爪保持不变', () => {
  for (const part of heads) {
    const a = set(set({}, 'extension', 'grip'), 'right', part)
    assert.equal(a.left.part, part)
    assert.ok(!a.right)
    assert.throws(() => set(a, 'right', 'single50'), /占用/)
    assert.throws(() => set(set({}, 'right', 'eight50'), 'left', part), /占用/)
    assert.equal(set(a, 'left', null).extension, a.extension)
  }
})
test('热循环器跨 A1/B1，真空预留 B3，废料槽固定于 D3', () => {
  const a = set({}, 'A1', 'cycler')
  assert.equal(a.B1.part, 'cycler')
  assert.throws(() => set(a, 'A1', 'rack'), /占用/)
  assert.throws(() => set(set({}, 'A1', 'rack'), 'B1', 'cycler'), /占用/)
  assert.throws(() => set({}, 'C3', 'vacuum'), /不兼容/)
  assert.throws(() => set(set({}, 'A3', 'vacuum'), 'B3', 'stacker'), /占用/)
  assert.throws(() => set({}, 'D2', 'chute'), /不兼容/)
  assert.equal(set({}, 'D3', 'chute').D3.part, 'chute')
})
test('适配器和枪头盒按实际座面装配，移动整组、单独移盖和移除下层', () => {
  for (const tip of tips) {
    const s = set(set(set({}, 'C1', 'adapter'), 'C1+', tip), 'C1++', 'lid')
    const moved = move(s, 'C1', 'D1')
    for (const suffix of ['', '+', '++']) assert.equal(moved['D1' + suffix], s['C1' + suffix])
    assert.deepEqual(localMm(s, 'C1'), [-14.25, -3.5, 0])
    assert.deepEqual(localMm(s, 'C1+'), [14.25, 3.5, 11])
    assert.deepEqual(localMm(s, 'C1++'), [0, 0, 84.75])
    const a = move(set(s, 'D1', 'rack'), 'C1++', 'D1+')
    assert.equal(a['D1+'].id, s['C1++'].id)
    assert.deepEqual(set(s, 'C1', null), {})
  }
})
test('扩展板及其两列独立上层随组移位，切换为标准位后不可留下孤立实例', () => {
  const s = set(set(set({}, 'A3', 'staging'), 'A3+', 'rack'), 'A4', 'plain-50ul')
  const next = move(s, 'A3', 'B3')
  assert.deepEqual(localMm(s, 'A4'), [164, 0, 14.5])
  assert.equal(next.B4, s.A4)
  assert.equal(next['B3+'], s['A3+'])
  assert.equal(next.A4, undefined)
  assert.throws(() => set(s, 'A4', 'adapter'), /不兼容/)
  assert.equal(Object.keys(set(next, 'B3', 'reader')).length, 1)
  const a = set(set({}, 'B3', 'stackerMagnetic'), 'B4', 'plain-50ul')
  assert.deepEqual(localMm(a, 'B4'), [161, 0, 31])
  assert.deepEqual(localMm(set(a, 'B3+', 'nest_96_wellplate_2ml_deep'), 'B3+'), [0, 0, 35.34]) // 38 mm seat, -2.66 mm plate offset
})
test('预设可保存和无损读取，拒绝旧版、伪造位置和恶意键名', () => {
  for (const name in presets) {
    const s = change({}, { kind: 'preset', name })
    const value = serialize(s)
    const restored = change({}, { kind: 'restore', value })
    assert.equal(serialize(restored), value)
    if (s.left) assert.notEqual(restored.left.id, s.left.id)
  }
  const restore = (positions) =>
    change({}, { kind: 'restore', value: JSON.stringify({ ...JSON.parse(serialize({})), positions }) })
  for (const invalid of [
    { __proto__: null, ['__proto__']: 'rack' },
    { left: 'head200', right: 'single50' },
    { A4: 'rack' },
    { 'C1+': 'lid' },
    { A3: 'vacuum', B3: 'trash' },
    { C3: 'rack', 'C3+': 'rack' },
  ])
    assert.throws(() => restore(invalid))
  assert.throws(() => change({}, { kind: 'restore', value: '{}' }), /版本/)
})
test('每个零件至少有一条可从空机开始的装配路径，所有子层位置都是有限数', () => {
  const seen = new Set()
  function visit(s, slot) {
    for (const p of options(slot, s)) {
      const next = set(s, slot, p)
      const key = primary(slot, p)
      assert.ok(localMm(next, key).every(Number.isFinite))
      if (seen.has(p)) continue
      seen.add(p)
      visit(next, key + '+')
      if (key.endsWith('3')) visit(next, key[0] + '4')
    }
  }
  for (const slot of slots) visit({}, slot)
  for (const p of [...wares.keys(), ...hardware, ...heads, ...tips, 'grip', 'hepa', 'lid'])
    assert.ok(seen.has(p), p)
  assert.equal(wares.size, 61)
  assert.equal(hardware.length, 21)
})
test('更换固定件时保留仍兼容的第四列与盒盖，失去支撑时一并移除', () => {
  const a = set(set(set({}, 'D3', 'staging'), 'D4', 'plain-20ul'), 'D4+', 'lid')
  const b = set(a, 'D3', 'stagingMagnetic')
  assert.equal(b.D4, a.D4)
  assert.equal(b['D4+'], a['D4+'])
  const c = set(b, 'D3', 'stacker')
  assert.equal(c.D4, a.D4)
  assert.deepEqual(localMm(c, 'D4'), [161, 0, 31])
  assert.deepEqual(Object.keys(set(c, 'D3', 'trash')), ['D3'])
})

test('fresh starts use a single removable A3 bin, independently of showcase and saved layouts', () => {
  const start = openingAssembly()
  assert.deepEqual(Object.keys(start), ['A3'])
  assert.equal(start.A3.part, 'trash')
  assert.notEqual(openingAssembly().A3.id, start.A3.id)
  assert.deepEqual(change(start, {kind:'set',slot:'A3',part:null}), {})
  assert.ok(showcase().B1)
  assert.equal(change({}, {kind:'restore',value:serialize(start)}).A3.part, 'trash')
})
