import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { createServer } from 'vite'
import { change, create, usbPort, availableUsbPorts, serialize } from '../src/flex/runtime/assembly.ts'
import { saveSnapshot, restoreSnapshot, sample } from '../src/bench/stock.ts'
import { planWiring } from '../src/bench/wiring.ts'

const ports = [1, 2, 3, 4, 5, 6, 7, 8]
const set = (s, slot, part) => change(s, { kind: 'set', slot, part })
const connect = (s, slot, port) => change(s, { kind: 'usb', slot, port })
const install = (s, slot, port) =>
  change(s, { kind: 'install', slot, item: { ...create('temperature'), usbPort: port } })
const restore = (layout) => change({}, { kind: 'restore', value: JSON.stringify(layout) })

test('温控模块两侧任选端口，布线跟随主机口，供电位仍由模块位置决定', () => {
  for (const slot of ['D1', 'D3']) {
    for (const port of ports) {
      const state = install({}, slot, port)
      assert.equal(usbPort(state, slot), port)
      assert.deepEqual(
        availableUsbPorts(state),
        ports.filter((n) => n !== port),
      )
      assert.deepEqual(availableUsbPorts(state, slot), ports)
      const {
        powered: [wire],
      } = planWiring(state)
      assert.equal(wire.supply, slot === 'D1' ? 3 : 7)
      assert.equal(wire.sign, slot === 'D1' ? -1 : 1)
      assert.equal(wire.usbSign ?? wire.sign, port <= 4 ? -1 : 1)
      assert.equal(wire.usb, [3, 2, 1, 0, 3, 2, 1, 0][port - 1])
    }
  }
})

test('同类模块改接端口、移位或撤下时保留身份，候选和旧快照互不影响', () => {
  const initial = install(install({}, 'D1', 2), 'C1', 6)
  const before = serialize(initial)
  const moved = change(initial, { kind: 'move', from: 'C1', to: 'A3' })
  assert.equal(moved.A3, initial.C1)
  assert.equal(usbPort(moved, 'A3'), 6)
  const rewired = connect(moved, 'A3', 8)
  assert.equal(rewired.A3.id, moved.A3.id)
  assert.equal(rewired.A3.usbPort, 8)
  assert.equal(rewired.D1, initial.D1)
  assert.equal(connect(rewired, 'A3', 8), rewired)
  assert.ok(Object.isFrozen(rewired.A3))
  const reduced = set(rewired, 'D1', null)
  assert.equal(reduced.A3, rewired.A3)
  assert.deepEqual(availableUsbPorts(reduced), [1, 2, 3, 4, 5, 6, 7])
  assert.equal(serialize(initial), before)
  assert.deepEqual(availableUsbPorts(initial), [1, 3, 4, 5, 7, 8])
})

test('拒绝自动或已选端口冲突，普通配置新增部件只使用剩余空口', () => {
  const preview = { A1: create('temperature'), B3: create('stacker') }
  for (const port of [1, 6]) assert.throws(() => install(preview, 'D3', port), /USB.*占用/)
  const old = restore({
    format: 'flex-static/1',
    software: '10.1.0',
    positions: { A3: 'reader', B1: 'cycler' },
  })
  assert.equal(usbPort(old, 'A3'), 5)
  assert.equal(usbPort(old, 'B1'), 2)
  const state = install(old, 'C1', 8)
  for (const port of [2, 5, 8]) assert.throws(() => install(state, 'D3', port), /USB.*占用/)
  assert.throws(() => connect(state, 'C1', 5), /USB.*占用/)
  for (const port of [0, 9, 3.5, '6', null, NaN]) {
    assert.throws(() => install(state, 'D3', port), /USB/)
    assert.throws(() => connect(state, 'C1', port), /USB/)
  }
  assert.throws(() => connect(set({}, 'D1', 'magnetic'), 'D1', 4), /USB/)
  const next = set(state, 'D3', 'temperature')
  assert.equal(next.C1, state.C1)
  assert.equal(next.A3, old.A3)
  assert.notEqual(usbPort(next, 'D3'), 8)
  assert.equal(availableUsbPorts(next).length, 4)
  assert.equal(set(next, 'C1', null).D3, next.D3)
})

test('集线器多塔共享唯一上游口，右侧已满时可从另一侧布线且不挤占已选端口', () => {
  let s = {}
  for (const [i, row] of ['A', 'B', 'C', 'D'].entries()) s = install(s, row + '1', 5 + i)
  s = set(set(s, 'A3', 'stacker'), 'C3', 'stackerMagnetic')
  const port = usbPort(s, 'A3')
  assert.ok(port > 0 && port <= 4)
  assert.equal(usbPort(s, 'C3'), port)
  assert.throws(() => install(s, 'D3', port), /USB.*占用/)
  const plan = planWiring(s)
  assert.equal(plan.hubSign, -1)
  assert.equal(plan.hubUSB, 4 - port)
  assert.deepEqual(
    plan.stacks.map((x) => x.port),
    [1, 3],
  )
  assert.equal(availableUsbPorts(s).length, 3)
  assert.equal(usbPort(set(s, 'A1', null), 'C3'), port)
  assert.deepEqual(restore(JSON.parse(serialize(s))), s)
  assert.equal(availableUsbPorts(set(set(s, 'A3', null), 'C3', null)).length, 4)
})

test('满配跨侧端口无重复，混合台面存档保留硬件身份和全部连接', () => {
  let state = {}
  for (const [i, slot] of ['A1', 'B1', 'C1', 'D1', 'A3', 'B3', 'C3', 'D3'].entries())
    state = install(state, slot, 8 - i)
  assert.deepEqual(availableUsbPorts(state), [])
  const archive = saveSnapshot({ state, stock: sample().stock })
  const next = restoreSnapshot(archive)
  assert.deepEqual(next.state, state)
  assert.equal(saveSnapshot(next), archive)
  assert.deepEqual(planWiring(next.state), planWiring(state))
})

test('拒绝虚假硬件记录、重复身份、无效 USB 编号以及集线器上游口不一致', () => {
  const state = set(set(install({}, 'C1', 6), 'A3', 'stacker'), 'C3', 'stacker')
  const file = JSON.parse(serialize(state))
  for (const mutate of [
    (r) => {
      r.D3 = { id: 'ghost', usbPort: 2 }
    },
    (r) => {
      r.A3.id = r.C1.id
    },
    (r) => {
      r.C1.id = ''
    },
    (r) => {
      r.C1.usbPort = '4'
    },
    (r) => {
      r.C1.usbPort = r.A3.usbPort
    },
    (r) => {
      r.A3.usbPort = 2
    },
  ]) {
    const hardware = structuredClone(file.hardware)
    mutate(hardware)
    assert.throws(() => restore({ ...file, hardware }))
  }
})

test('两套场景中温控模块的金属插头确实位于所选端口，跨侧接线绕到机身背后', async () => {
  // Use Vite only as a local TypeScript loader. No browser, network or GLBs required.
  const vite = await createServer({
    root: resolve(import.meta.dirname, '..'),
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    const { makeBenchPower, disposeBenchPower } = await vite.ssrLoadModule('/src/world/benchPower.ts')
    for (const room of ['lab', 'show']) {
      for (const slot of ['D1', 'D3']) {
        for (const port of ports) {
          const root = await makeBenchPower(room, planWiring(install({}, slot, port)))
          const points = (key) => root.getObjectByName('Cable assembly · ' + key).geometry.attributes.position
          const metal = points('steel')
          const x = port > 4 ? 433 : -432.6
          const y = [202.6, 187.2, 171.8, 156.4][(port - 1) % 4]
          let hits = 0
          for (let i = 0; i < metal.count; i++) {
            if (
              Math.abs(metal.getX(i) - x) < 4 &&
              Math.abs(metal.getY(i) - y) < 3 &&
              Math.abs(metal.getZ(i) + 308) < 7
            )
              hits++
          }
          assert.ok(hits > 20, [room, slot, port].join('/'))
          const cable = points('data')
          let rear = Infinity
          for (let i = 0; i < cable.count; i++) {
            assert.ok(Number.isFinite(cable.getX(i) + cable.getY(i) + cable.getZ(i)))
            if (Math.abs(cable.getX(i)) < 150) rear = Math.min(rear, -cable.getZ(i))
          }
          if ((slot === 'D1') !== port <= 4) assert.ok(Number.isFinite(rear) && rear > 340)
          disposeBenchPower(root)
        }
      }
    }
  } finally {
    await vite.close()
  }
})
