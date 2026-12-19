import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planHardware } from '../src/flex/runtime/runSetup.ts'
import { hardwareTarget } from '../src/flex/runtime/hardwareTarget.ts'
import { fixtures, hardware, options, tools } from '../src/flex/runtime/assembly.ts'
import { definitionFor } from '../src/flex/runtime/devices.ts'

test('官方型号生成的硬件配置保留复合安装位与 USB', () => {
  const target = hardwareTarget(
    {
      left: 'flex_1channel_50',
      B1: 'thermocyclerModuleV2',
      C4: 'flexStackerModuleV1',
      C3: 'magneticBlockV1',
    },
    { C4: 6 },
  )
  assert.deepEqual(target, {
    positions: { left: 'single50', B1: 'cycler', C3: 'stackerMagnetic' },
    usbPorts: { C3: 6 },
  })
  const plan = planHardware({}, target)
  assert.equal(plan.ready, false)
  assert.equal(plan.next.C3.usbPort, 6)
  assert.equal(planHardware(plan.next, target).ready, true)
})

test('所有已绑定工具和固定件可以按官方型号或明确的装配键查找，真空附件不能猜测', () => {
  for (const mount of tools) {
    for (const key of options(mount)) {
      if (mount === 'right' && key.startsWith('head')) continue
      assert.equal(hardwareTarget({ [mount]: definitionFor(key).model }).positions[mount], key)
    }
  }
  for (const key of hardware) {
    const slot = fixtures[key].slots[0]
    assert.equal(hardwareTarget({ [slot]: key }).positions[slot], key)
    if (key.startsWith('vacuum')) continue
    for (const name of [fixtures[key].id, definitionFor(key).model]) {
      assert.equal(hardwareTarget({ [slot]: name }).positions[slot], key)
    }
  }
  assert.throws(() => hardwareTarget({ A3: 'vacuumModuleV1' }), /vacuumShort.*vacuumTall/)
})

test('分别声明第三、四列与直接声明六种组合板得到相同的硬件目标', () => {
  for (const [inner, stacker, staging] of [
    ['magnetic', 'stackerMagnetic', 'stagingMagnetic'],
    ['chute', 'stackerChute', 'chuteStaging'],
    ['chuteCovered', 'stackerChuteCovered', 'chuteStagingCovered'],
  ]) {
    const D3 = fixtures[inner].id
    for (const [outer, combined] of [
      ['stacker', stacker],
      ['staging', staging],
    ]) {
      const D4 = fixtures[outer].id
      const expected = hardwareTarget({ D3: fixtures[combined].id })
      assert.deepEqual(hardwareTarget({ D3, D4 }), expected)
      assert.deepEqual(hardwareTarget({ D4, D3 }), expected)
      assert.deepEqual(hardwareTarget({ D4 }), hardwareTarget({ D3: outer }))
    }
  }
})

test('运行依赖可按第四列逻辑地址指定堆栈，允许要求真空主件而不预设围框', () => {
  assert.deepEqual(hardwareTarget({ C4: 'flexStackerModuleV1' }, { C4: 7 }, 'dependencies'), {
    scope: 'dependencies',
    positions: { C3: 'stacker' },
    usbPorts: { C3: 7 },
  })
  assert.deepEqual(hardwareTarget({ A3: 'vacuumModuleV1' }, undefined, 'dependencies'), {
    scope: 'dependencies',
    positions: { A3: 'vacuum' },
  })
  assert.throws(() => hardwareTarget({ A3: 'vacuumModuleV1' }, undefined, 'exact'))
  assert.throws(() => hardwareTarget({ left: 'single50' }, undefined, 'typo'))
})

test('无效型号、挂载冲突、错误接口和非清单输入都明确拒绝', () => {
  for (const args of [
    [{ A1: 'temperatureModuleV1' }],
    [{ left: 'unknown' }],
    [{ X4: 'flexStackerModuleV1' }],
    [{ A4: 'temperatureModuleV2' }],
    [{ A3: 'flexStackerModuleV1', A4: 'flexStackerModuleV1' }],
    [{ B3: 'absorbanceReaderV1', B4: 'flexStackerModuleV1' }],
    [{ left: 'flex_96channel_200', right: 'flex_1channel_50' }],
    [{ A1: 'trash', B1: 'thermocyclerModuleV2' }],
    [{ A3: 'magneticBlockV1', A4: 'flexStackerModuleV1' }, { A3: 5 }],
    [{ B4: 'flexStackerModuleV1' }, { B4: 1 }],
    [
      { B4: 'stacker', A4: 'stacker' },
      { A4: 5, B4: 6 },
    ],
    [
      { A1: 'temperature', B1: 'temperature' },
      { A1: 1, B1: 1 },
    ],
    [{}, { A4: 6 }],
    [JSON.parse('{"__proto__":"heaterShakerModuleV1"}')],
    [new Map()],
    [{}, []],
    [Object.defineProperty({}, 'A1', { value: 'temperature' })],
  ])
    assert.throws(() => hardwareTarget(...args))
})
