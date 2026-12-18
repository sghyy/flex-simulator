import { createDevice } from '../src/app/device.ts'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { change, localMm } from '../src/flex/runtime/assembly.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { projectJoint } from '../src/flex/visual/jointProjection.ts'
import { buildModule } from '../src/flex/visual/modules.ts'
import { createShakerOrbit } from '../src/flex/visual/shakerOrbit.ts'
import { connectRuntime } from '../src/flex/visual/connectRuntime.ts'

const loader = new GLTFLoader().register(() => ({
  name: 'NO_TEXTURES',
  loadTexture: () => Promise.resolve(null),
}))
const bytes = await readFile(new URL('../public/models/local/mod-shaker.glb', import.meta.url))
const { scene, animations } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
scene.animations = animations
const files = new Map([['mod-shaker', scene]])
const track = animations.find((a) => a.name === 'R10_HS_Orbit').tracks[0]
const world = (o) => o.getWorldPosition(new Vector3())
const near = (a, b) => assert.ok(a.distanceTo(b) < 1e-7, `${a.toArray()} != ${b.toArray()}`)

function fixture() {
  let assembly = {}
  const devices = new Devices()
  const installed = new Map()
  for (const slot of ['D1', 'D3']) {
    assembly = change(assembly, { kind: 'set', slot, part: 'shaker' })
    assembly = change(assembly, { kind: 'set', slot: slot + '+', part: 'opentrons_96_deep_well_adapter' })
  }
  devices.reconcile(assembly)
  const make = (slot) => {
    const group = buildModule('shaker', slot, files)
    group.name = 'shaker'
    group.rotation.y = 0.7
    group.position.set(2, 0.05, -1.23)
    const device = devices.at(slot)
    const load = new Group()
    const [x, y, z] = localMm(assembly, slot + '+')
    load.position.set(x / 1000, z / 1000, -y / 1000)
    group.add(load)
    installed.set(device.id, group)
    installed.set(devices.at(slot + '+').id, load)
    const platform = group.getObjectByName('SHAKER_PLATFORM')
    const latch = group.getObjectByName('LATCH_INBOARD_JAW')
    const frame = group.getObjectByName('CADDY')
    const rest = platform.position.clone(),
      seat = load.position.clone()
    const payloadOffset = world(load).sub(world(platform))
    const fixed = world(frame)
    const set = (shakeSpeedRpm) => devices.commit(device, { shakeSpeedRpm })
    function follows() {
      near(world(load).sub(world(platform)), payloadOffset)
      near(world(frame), fixed)
    }
    function check(key) {
      near(platform.position, new Vector3().fromArray(track.values, key * 3))
      follows()
    }
    function stopped() {
      assert.deepEqual(platform.position, rest)
      assert.deepEqual(load.position, seat)
    }
    return { set, check, stopped, follows, rest, latch, group, load, platform, device }
  }
  const orbit = createShakerOrbit({ installed })
  return {
    assembly,
    stop: (target) => orbit.stop(target.device.id, 350),
    installed,
    make,
    left: make('D1'),
    right: make('D3'),
    at: (ms, reduced = false, getTurns) => orbit.sample(devices, ms, reduced, getTurns),
  }
}

test('device phase survives GLB rebinding and skipped visual frames', () => {
  const { left, right, at, make } = fixture()
  left.set(600)
  right.set(300)
  const phase = (device) => (device === left.device ? 3.25 : 1.5)
  at(500, false, phase)
  left.check(40)
  right.check(48)
  at(600, true, phase)
  left.stopped()
  right.stopped()
  at(1000, false, phase)
  left.check(40)
  const replacement = make('D1')
  at(1500, false, phase)
  left.stopped()
  replacement.check(40)
  right.check(48)
})

test('振荡平台 · GLB 起步、稳态循环与独立实例，第三列旋转后负载相随', () => {
  const { left, right, at } = fixture()
  assert.equal(at(0), false)
  left.set(600)
  right.set(300)
  projectJoint(right.group, 'latch', 0.45)
  const pose = right.latch.quaternion.clone()
  for (const ms of [0, 25, 50, 100, 150, 175, 200, 250, 300, 375, 10000, 200, 10000]) {
    assert.equal(at(1000 + ms), true)
    const key = (turns) => Math.round((turns < 1 ? turns : 1 + (turns % 1)) * 32)
    left.check(key(ms / 100))
    right.check(key(ms / 200))
    assert.ok(right.latch.quaternion.equals(pose))
  }
  left.set(0)
  assert.equal(at(11025), true)
  left.stopped()
  right.check(36)
  right.set(0)
  assert.equal(at(11025), false)
  right.stopped()
})

test('振荡平台 · 改速连续，减少动态、停止和移除恢复原位，不污染新装配', () => {
  const { left, at, make, installed } = fixture()
  left.set(600)
  at(0)
  at(125)
  left.check(40)
  left.set(300)
  at(125)
  left.check(40)
  at(175)
  left.check(48)
  assert.equal(at(175, true), false)
  left.stopped()
  at(500)
  left.stopped()
  at(700)
  left.check(32)
  const replacement = make('D1')
  assert.equal(at(720), true)
  left.stopped()
  at(920)
  replacement.check(32)
  const elsewhere = new Group()
  elsewhere.add(replacement.load)
  replacement.load.position.set(3, 4, 5)
  installed.delete(replacement.device.id)
  assert.equal(at(960), false)
  assert.deepEqual(replacement.load.position.toArray(), [3, 4, 5])
  near(replacement.platform.position, new Vector3().fromArray(track.values))
})

test('振荡尾段 · 从任意相位收回，负载相随，暂停、倒放、取消与独立实例', () => {
  for (const start of [25, 125, 173]) {
    const { left, right, at, stop } = fixture()
    left.set(300)
    right.set(600)
    at(0)
    at(start)
    const { platform, rest } = right
    const initial = platform.position.clone()
    const radius = initial.distanceTo(rest)
    const motion = stop(right)
    const reference = (k) => new Vector3().fromArray(track.values, 3 * (160 + k)).distanceTo(rest)
    let previous = initial
    for (let k = 0; k <= 32; k++) {
      const elapsed = (motion.duration * k) / 32
      motion.sample(elapsed)
      assert.ok(Math.abs(platform.position.distanceTo(rest) - (radius * reference(k)) / reference(0)) < 1e-8)
      assert.ok(platform.position.distanceTo(previous) < 0.0007)
      right.follows()
      previous = platform.position.clone()
      at(start + elapsed)
      near(platform.position, previous)
    }
    near(platform.position, rest)
    motion.sample(125)
    const pose = platform.position.clone()
    motion.sample(85)
    motion.sample(125)
    near(platform.position, pose)
    at(1000)
    near(platform.position, pose)
    left.check(32)
    motion.reset()
    near(platform.position, initial)
    at(1000)
    near(platform.position, initial)
    at(1025)
    assert.ok(platform.position.distanceTo(initial) > 0.0001)
    right.follows()
    const next = stop(right)
    const restarted = platform.position.clone()
    motion.sample(350)
    motion.commit()
    near(platform.position, restarted)
    next.sample(Infinity)
    near(platform.position, rest)
    next.commit()
    right.set(0)
    at(1100)
    right.stopped()
  }
})

test('振荡尾段 · 取消、暂停、跳过及减少动态经过实际渲染入口，负载与平台同时归位', async (t) => {
  const { assembly, installed, left } = fixture()
  const noop = () => {}
  const pref = { matches: false }
  const old = globalThis.matchMedia
  globalThis.matchMedia = () => pref
  t.after(() => {
    if (old === undefined) delete globalThis.matchMedia
    else globalThis.matchMedia = old
  })
  const machine = {
    installed,
    manual: { openness: 0 },
    screen: { bindDisplay: noop, setModuleControls: noop, refreshModules: noop, refreshRunSetup: noop },
  }
  const menu = { state: assembly, open: false }
  const { flex, tick } = connectRuntime(createDevice(menu.state), machine, menu, noop, noop, noop, noop)
  const { engine } = flex
  const target = flex.deck.D1.module
  const radius = () => left.platform.position.distanceTo(left.rest)
  const start = (ms) => {
    engine.devices.commit(target, { shakeSpeedRpm: 600 })
    tick(ms)
    tick(ms + 100)
    tick(ms + 125)
    assert.ok(radius() > 0.00099)
    left.follows()
    return target.deactivate_shaker()
  }
  const cancelled = start(0)
  const entry = left.platform.position.clone()
  tick(135)
  tick(235)
  assert.ok(radius() > 0 && radius() < 0.00099)
  engine.pause()
  const held = left.platform.position.clone()
  tick(520)
  near(left.platform.position, held)
  engine.cancel()
  await assert.rejects(cancelled, { name: 'Cancelled' })
  near(left.platform.position, entry)
  const skip = target.deactivate_shaker()
  engine.skip()
  await skip
  left.stopped()
  const reduced = start(600)
  tick(735)
  pref.matches = true
  tick(765)
  await reduced
  left.stopped()
  pref.matches = false
  const finished = start(800)
  for (let elapsed = 0; elapsed <= 360; elapsed += 10) {
    tick(925 + elapsed)
    left.follows()
  }
  await finished
  left.stopped()
})
