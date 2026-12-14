import { test } from 'node:test'
import assert from 'node:assert/strict'
import { change, serialize } from '../src/flex/runtime/assembly.ts'
import { planWiring } from '../src/bench/wiring.ts'

function assemble(parts) {
  let state = {}
  for (const [slot, part] of Object.entries(parts)) state = change(state, { kind: 'set', slot, part })
  return state
}

function checkOutlets({ powered, readers, stacks, hubUSB }) {
  const sockets = [...powered, ...readers].map(({ sign, usb }) => [sign, usb])
  if (hubUSB !== null) sockets.push([1, hubUSB])
  assert.equal(new Set(sockets.map(String)).size, sockets.length)
  for (const [, index] of sockets) assert.ok([0, 1, 2, 3].includes(index))
  assert.equal(new Set(powered.map((m) => m.supply)).size, powered.length)
  assert.equal(new Set(stacks.map((m) => m.port)).size, stacks.length)
}

test('空载、常规工具、磁力块和扩展板不占用外接电源和接口', () => {
  const empty = { powered: [], readers: [], stacks: [], hubUSB: null }
  assert.deepEqual(planWiring({}), empty)
  const demo = change({}, { kind: 'preset', name: 'showcase' })
  assert.deepEqual(planWiring(demo), empty)
  const passive = assemble({ A1: 'magnetic', B3: 'staging', B4: 'rack', D3: 'chute' })
  assert.deepEqual(planWiring(passive), empty)
})

test('16 种堆栈布局下 S 口固定，共用后排堆栈对应的 USB，其余右侧端口可供读板仪使用', () => {
  const sites = [
    { slot: 'A3', row: 0, port: 1 },
    { slot: 'B3', row: 1, port: 2 },
    { slot: 'C3', row: 2, port: 3 },
    { slot: 'D3', row: 3, port: 4 },
  ]
  for (let mask = 0; mask < 16; mask++) {
    const expected = sites.filter(({ row }) => mask & (1 << row))
    const parts = {}
    for (const site of sites) {
      parts[site.slot[0] + '1'] = 'temperature'
      parts[site.slot] = expected.includes(site) ? 'stacker' : 'reader'
    }
    const plan = planWiring(assemble(parts))
    assert.deepEqual(plan.stacks, expected)
    assert.equal(plan.hubUSB, expected.length ? [3, 2, 1, 0][expected[0].row] : null)
    assert.equal(plan.powered.length, 4)
    assert.equal(plan.readers.length, 4 - expected.length)
    for (const reader of plan.readers) {
      assert.equal(reader.sign, 1)
      assert.equal(reader.usb, [3, 2, 1, 0][reader.row])
    }
    checkOutlets(plan)
  }
})

test('两侧八个模块均有独立电源位，装配先后顺序、序列化和移除其他件不改变分配', () => {
  const slots = ['A1', 'B1', 'C1', 'D1', 'A3', 'B3', 'C3', 'D3']
  const parts = slots.map((slot, i) => [slot, i % 2 ? 'temperature' : 'shaker'])
  const state = assemble(Object.fromEntries(parts))
  const plan = planWiring(state)
  assert.equal(plan.powered.length, 8)
  for (const { slot, supply, sign, usb } of plan.powered) {
    assert.equal(supply, slots.indexOf(slot))
    assert.equal(sign, slot.endsWith('1') ? -1 : 1)
    assert.equal(usb, [3, 2, 1, 0, 3, 2, 1, 0][supply])
  }
  checkOutlets(plan)
  assert.deepEqual(planWiring(assemble(Object.fromEntries(parts.reverse()))), plan)
  assert.deepEqual(planWiring(change({}, { kind: 'restore', value: serialize(state) })), plan)
  for (const slot of slots) {
    const reduced = planWiring(change(state, { kind: 'set', slot, part: null }))
    assert.deepEqual(reduced.powered, plan.powered.filter((m) => m.slot !== slot))
  }
})

test('热循环跨两格只占 B1 一套外设，混装时读板仪仅占 USB，堆栈共用一条主机线', () => {
  const state = assemble({ A1: 'cycler', A3: 'reader', B3: 'stackerMagnetic', C3: 'shaker', D3: 'stacker' })
  const plan = planWiring(state)
  assert.deepEqual(plan.powered, [
    { slot: 'B1', part: 'cycler', sign: -1, row: 1, usb: 2, supply: 1 },
    { slot: 'C3', part: 'shaker', sign: 1, row: 2, usb: 1, supply: 6 },
  ])
  assert.deepEqual(plan.readers, [{ slot: 'A3', part: 'reader', sign: 1, row: 0, usb: 3 }])
  assert.equal(plan.hubUSB, 2)
  checkOutlets(plan)
  const reduced = planWiring(change(state, { kind: 'set', slot: 'B3', part: null }))
  assert.equal(reduced.hubUSB, 0)
  assert.deepEqual(reduced.stacks, [{ slot: 'D3', row: 3, port: 4 }])
  assert.deepEqual(reduced.powered, plan.powered)
  assert.deepEqual(reduced.readers, plan.readers)
})

test('堆栈组合件和第四列物件均沿用同一塔体与 S 口', () => {
  const expected = planWiring(assemble({ D3: 'stacker' }))
  for (const part of ['stacker', 'stackerMagnetic', 'stackerChute', 'stackerChuteCovered']) {
    const state = assemble({ D3: part, D4: 'rack' })
    assert.deepEqual(planWiring(state), expected)
  }
})

test('穷举八个位置的有线模块与空位组合，无漏件、无端口或电源位冲突', () => {
  const slots = ['A1', 'B1', 'C1', 'D1', 'A3', 'B3', 'C3', 'D3']
  let checked = 0
  function visit(state, index) {
    const slot = slots[index]
    if (!slot) {
      const plan = planWiring(state)
      assert.equal(plan.powered.length + plan.readers.length + plan.stacks.length, Object.keys(state).length)
      checkOutlets(plan)
      checked++
      return
    }
    visit(state, index + 1)
    const choices = ['temperature', 'shaker']
    if (slot.endsWith('3')) choices.push('reader', 'stacker')
    if (slot === 'B1' && !state.A1) choices.push('cycler')
    for (const part of choices) visit({ ...state, [slot]: { part, id: slot } }, index + 1)
  }
  visit({}, 0)
  assert.equal(checked, (3 ** 4 + 3 ** 2) * 5 ** 4)
})
