import assert from 'node:assert/strict'
import { test } from 'node:test'
import { change, presets, serialize, usbPort, validate } from '../src/flex/runtime/assembly.ts'
import { hardwareRequirements, planHardware } from '../src/flex/runtime/runSetup.ts'

const preset = (name) => change({}, { kind: 'preset', name })
const prepare = (positions, usbPorts) => planHardware({}, { positions, usbPorts }).next
const add = (state, slot, part) => change(state, { kind: 'set', slot, part })
const need = (positions, usbPorts) => ({ scope: 'dependencies', positions, usbPorts })
const requiredPlan = (state, positions, usbPorts) => planHardware(state, need(positions, usbPorts))

test('运行依赖保留额外硬件、端口和无冲突耗材，空依赖与明确空配置完全不同', () => {
  const state = preset('full')
  for (const positions of [{}, { B1: 'cycler' }, { B2: 'magnetic', C1: 'temperature' }]) {
    const plan = requiredPlan(state, positions)
    assert.equal(plan.next, state)
    assert.equal(plan.ready, true)
    assert.deepEqual(plan.changes, [])
  }
  assert.equal(planHardware(state, { positions: {}, scope: 'exact' }).ready, false)
  const plan = requiredPlan(state, { left: 'single50' })
  assert.deepEqual(plan.changes, [
    { slot: 'left', kind: 'different', actual: 'head1000', required: 'single50' },
  ])
  for (const [slot, item] of Object.entries(state)) if (slot !== 'left') assert.equal(plan.next[slot], item)
  assert.equal(requiredPlan(plan.next, { left: 'single50' }).ready, true)
})

test('指定依赖释放联占冲突，反方向变更也只影响实际覆盖的槽位', () => {
  for (const [large, small] of [
    [{ left: 'head200' }, { right: 'eight50' }],
    [{ B1: 'cycler' }, { A1: 'temperature' }],
    [{ A3: 'vacuumShort' }, { B3: 'reader' }],
  ]) {
    for (const [original, wanted] of [
      [large, small],
      [small, large],
    ]) {
      const state = prepare({ extension: 'grip', D1: 'trash', ...original })
      const { next, changes } = requiredPlan(state, wanted)
      assert.deepEqual(hardwareRequirements(next).positions, { extension: 'grip', D1: 'trash', ...wanted })
      assert.equal(next.extension, state.extension)
      assert.equal(next.D1, state.D1)
      assert.deepEqual(changes.map((c) => c.kind).sort(), ['extra', 'missing'])
    }
  }
  assert.throws(() => requiredPlan({}, { left: 'head200', right: 'single50' }))
  assert.throws(() => requiredPlan({}, { A1: 'trash', B1: 'cycler' }))
  assert.throws(() => requiredPlan({}, { A3: 'vacuum', B3: 'reader' }))
  const custom = prepare({ A3: 'vacuumTall' })
  assert.equal(requiredPlan(custom, { A3: 'vacuum' }).next, custom)
  assert.equal(requiredPlan(custom, { A3: 'vacuumShort' }).next.A3.part, 'vacuumShort')
})

test('组合板可分别满足对应的第三、四列依赖，只替换冲突的一半', () => {
  for (const [inner, tower, staging] of [
    ['magnetic', 'stackerMagnetic', 'stagingMagnetic'],
    ['chute', 'stackerChute', 'chuteStaging'],
    ['chuteCovered', 'stackerChuteCovered', 'chuteStagingCovered'],
  ]) {
    for (const [outer, combined] of [
      ['stacker', tower],
      ['staging', staging],
    ]) {
      const both = prepare({ D3: combined })
      for (const part of [inner, outer, combined]) assert.equal(requiredPlan(both, { D3: part }).next, both)
      const bare = add(prepare({ D3: outer }), 'D4', 'rack')
      const { next, changes } = requiredPlan(bare, { D3: inner })
      assert.equal(next.D3.id, bare.D3.id)
      assert.equal(next.D3.part, combined)
      assert.equal(next.D4, bare.D4)
      assert.deepEqual(changes, [{ slot: 'D3', kind: 'different', actual: outer, required: combined }])
      assert.equal(requiredPlan(prepare({ D3: inner }), { D3: outer }).next.D3.part, combined)
    }
  }
  const previous = prepare({ D3: 'stackerChuteCovered' }, { D3: 7 })
  const magnetic = requiredPlan(previous, { D3: 'magnetic' }).next
  assert.equal(magnetic.D3.part, 'stackerMagnetic')
  assert.equal(magnetic.D3.id, previous.D3.id)
  assert.equal(magnetic.D3.usbPort, 7)
  assert.equal(requiredPlan(previous, { D3: 'chute' }).next.D3.part, 'stackerChute')
  assert.equal(requiredPlan(previous, { D3: 'staging' }).next.D3.part, 'chuteStagingCovered')
  assert.equal(requiredPlan(previous, { D3: 'reader' }).next.D3.part, 'reader')
})

test('依赖中的显式 USB 约束只释放冲突连接，不得借用未声明的额外硬件', () => {
  const state = prepare(
    { A1: 'temperature', B1: 'shaker', A3: 'stackerMagnetic', B3: 'stacker' },
    { A1: 1, B1: 3, A3: 5 },
  )
  const { next, changes } = requiredPlan(state, { A1: 'temperature' }, { A1: 5 })
  assert.equal(next.A1.usbPort, 5)
  assert.equal(next.B1, state.B1)
  assert.equal(next.A3.usbPort, next.B3.usbPort)
  assert.ok(next.A3.usbPort >= 6)
  assert.deepEqual(changes.map((c) => c.slot).sort(), ['A1', 'A3', 'B3'])
  for (const slot of Object.keys(next)) assert.equal(next[slot].id, state[slot].id)
  assert.throws(() => requiredPlan(state, { A3: 'magnetic' }, { A3: 7 }), /USB/)
  assert.throws(() => requiredPlan(state, {}, { A1: 2 }), /USB/)
  assert.equal(requiredPlan(next, { A1: 'temperature' }, { A1: 5 }).next, next)
})

test('未完成的分析不能作为空布局执行；无效的范围与状态不得退回默认值', () => {
  const state = preset('full')
  const initial = serialize(state)
  for (const scope of ['exact', 'dependencies']) {
    for (const [analysis, name] of [
      ['pending', 'AnalysisPending'],
      ['failed', 'AnalysisFailed'],
    ]) {
      assert.throws(() => planHardware(state, { scope, positions: {}, analysis }), { name })
    }
  }
  assert.throws(() => planHardware(state, { scope: 'dependency', positions: {} }))
  assert.throws(() => planHardware(state, { analysis: 'ready', positions: {} }))
  assert.throws(() => planHardware(state, { scope: 'dependencies', analysis: 'completed' }))
  assert.equal(planHardware(state, { ...need({}), analysis: 'completed' }).next, state)
  assert.equal(serialize(state), initial)
})

test('所有预设互换后都满足硬件目标，检查不改原机，重复准备不重建实例', () => {
  const states = Object.keys(presets).map(preset)
  for (const state of states) {
    const before = serialize(state)
    for (const target of states) {
      for (const includeUsb of [true, false]) {
        const requirements = hardwareRequirements(target, includeUsb)
        const plan = planHardware(state, requirements)
        assert.equal(plan.initial, state)
        assert.equal(plan.ready, state === target)
        assert.deepEqual(hardwareRequirements(plan.next, includeUsb), requirements)
        assert.equal(serialize(state), before)
        assert.ok(Object.isFrozen(plan.next))
        const again = planHardware(plan.next, requirements)
        assert.equal(again.ready, true)
        assert.deepEqual(again.changes, [])
        assert.equal(again.next, plan.next)
      }
    }
  }
  assert.deepEqual(hardwareRequirements(preset('full')), {
    positions: {
      left: 'head1000',
      extension: 'grip',
      roof: 'hepa',
      A3: 'stacker',
      B1: 'cycler',
      B2: 'magnetic',
      B3: 'reader',
      C1: 'temperature',
      C3: 'shaker',
      D1: 'trash',
      D3: 'staging',
    },
  })
})

test('96 通道占用右位，目标未列出的硬件要移除，保留同位置的夹爪及无冲突耗材', () => {
  const state = preset('showcase')
  const plan = planHardware(state, { positions: { left: 'head200', extension: 'grip', roof: 'hepa' } })
  assert.deepEqual(plan.changes, [
    { slot: 'left', kind: 'different', actual: 'single1000', required: 'head200' },
    { slot: 'right', kind: 'extra', actual: 'eight50' },
    { slot: 'roof', kind: 'missing', required: 'hepa' },
  ])
  assert.equal(plan.next.right, undefined)
  assert.equal(plan.next.extension, state.extension)
  assert.equal(plan.next.C2, state.C2)
  assert.notEqual(plan.next.left.id, state.left.id)
  const empty = planHardware(plan.next, { positions: {} }).next
  assert.deepEqual(Object.keys(empty).sort(), ['B1', 'C2', 'D1', 'D3'])
})

test('检查联占区域和整条耗材链，每件只报告一次，不能将兼容的耗材转挂到新载体', () => {
  let state = add({}, 'A1', 'adapter')
  state = add(state, 'A1+', 'rack')
  state = add(state, 'A1++', 'lid')
  state = add(state, 'B1', 'rack')
  state = add(state, 'B3', 'temperature')
  state = add(state, 'C3', 'staging')
  state = add(state, 'C4', 'rack')
  state = add(state, 'C4+', 'lid')
  const { changes, next } = planHardware(state, {
    positions: { B1: 'cycler', A3: 'vacuumTall', C3: 'stacker' },
  })
  assert.deepEqual(
    changes
      .filter((c) => c.kind === 'blocked')
      .map((c) => c.slot)
      .sort(),
    ['A1', 'A1+', 'A1++', 'B1', 'C4', 'C4+'],
  )
  assert.deepEqual(Object.keys(next).sort(), ['A3', 'B1', 'C3'])
  assert.ok(changes.some((c) => c.slot === 'B3' && c.kind === 'extra'))
  assert.ok(changes.some((c) => c.slot === 'B1' && c.kind === 'missing'))
})

test('组合件只换附件时保留外侧承载和身份，第三列支撑改变时清空该分支', () => {
  const state = preset('full')
  const { positions } = hardwareRequirements(state)
  const { next, changes } = planHardware(state, { positions: { ...positions, A3: 'stackerMagnetic' } })
  assert.equal(next.A3.id, state.A3.id)
  assert.equal(next.A4, state.A4)
  assert.equal(next['A3+'], undefined)
  assert.deepEqual(changes.map((c) => c.kind).sort(), ['blocked', 'different'])
  assert.equal(next['D2+'], state['D2+'])
})

test('同型号按槽位独立匹配，支持端口交换，显式占用只挪开冲突的连接', () => {
  const positions = { A1: 'temperature', B1: 'temperature', C1: 'shaker' }
  const state = prepare(positions, { A1: 2, B1: 1, C1: 6 })
  assert.equal(planHardware(state, { positions }).next, state)
  const swapped = planHardware(state, { positions, usbPorts: { A1: 1, B1: 2 } })
  assert.deepEqual(
    swapped.changes.map((c) => [c.slot, c.kind, c.actualPort, c.requiredPort]),
    [
      ['A1', 'usb', 2, 1],
      ['B1', 'usb', 1, 2],
    ],
  )
  const { next } = planHardware(state, { positions, usbPorts: { A1: 1 } })
  assert.equal(next.A1.usbPort, 1)
  assert.notEqual(next.B1.usbPort, 1)
  assert.equal(next.C1, state.C1)
  for (const k of Object.keys(positions)) assert.equal(next[k].id, state[k].id)
})

test('堆栈共用一个 hub，跨组合变更保留端口，旧左侧接线可保留但新接线需用右侧', () => {
  const positions = { A3: 'stacker', B3: 'stackerMagnetic', D3: 'stackerChuteCovered' }
  const state = prepare(positions, { B3: 8 })
  assert.deepEqual(hardwareRequirements(state, true).usbPorts, { A3: 8, B3: 8, D3: 8 })
  const { next } = planHardware(state, { positions: { B3: 'stacker', C3: 'stacker', D3: 'stackerChute' } })
  assert.deepEqual(hardwareRequirements(next, true).usbPorts, { B3: 8, C3: 8, D3: 8 })
  assert.equal(next.B3.id, state.B3.id)
  const legacy = validate({ A3: Object.freeze({ ...state.A3, usbPort: 2 }) })
  assert.equal(planHardware(legacy, hardwareRequirements(legacy, true)).next, legacy)
  assert.throws(() => prepare(positions, { A3: 2 }), /USB/)
  assert.throws(() => prepare(positions, { A3: 6, B3: 7 }), /USB/)
})

test('新增 hub 时可以释放未指定的右侧端口，无法满足的约束必须报错', () => {
  const tools = { A1: 'shaker', B1: 'shaker', C1: 'temperature', D1: 'temperature' }
  const ports = { A1: 5, B1: 6, C1: 7, D1: 8 }
  const state = prepare(tools, ports)
  const positions = { ...tools, A3: 'stacker' }
  const { next } = planHardware(state, { positions })
  assert.ok(usbPort(next, 'A3') >= 5)
  assert.equal(new Set(Object.values(next).map((i) => i.usbPort)).size, 5)
  assert.throws(() => planHardware(state, { positions, usbPorts: ports }), /USB/)
})

test('拒绝未知键、随意写入耗材、非主位置、联占冲突和无效 USB', () => {
  const state = preset('full')
  const before = serialize(state)
  for (const target of [
    undefined,
    null,
    [],
    {},
    { positions: null },
    { positions: [] },
    { positions: {}, other: {} },
    { positions: Object.create({ left: 'single50' }) },
    { positions: JSON.parse('{"__proto__":"grip"}') },
    { positions: { Z3: 'stacker' } },
    { positions: { A1: 'unknown' } },
    { positions: { C1: null } },
    { positions: { B2: 'rack' } },
    { positions: { left: 'grip' } },
    { positions: { right: 'head1000' } },
    { positions: { A1: 'cycler' } },
    { positions: { A1: 'shaker', B1: 'cycler' } },
    { positions: { left: 'head1000', right: 'eight50' } },
    { positions: { A3: 'vacuum', B3: 'reader' } },
    { positions: { A3: 'stacker', A4: 'trash' } },
    { positions: { 'A3+': 'magnetic' } },
    { positions: {}, usbPorts: null },
    { positions: {}, usbPorts: [] },
    { positions: {}, usbPorts: { A1: 3 } },
    { positions: { A1: 'trash' }, usbPorts: { A1: 2 } },
    { positions: { A1: 'shaker', B1: 'temperature' }, usbPorts: { A1: 3, B1: 3 } },
    ...[0, 9, 1.5, '2', null, NaN].map((A1) => ({ positions: { A1: 'shaker' }, usbPorts: { A1 } })),
  ])
    assert.throws(() => planHardware(state, target))
  assert.equal(serialize(state), before)
})
