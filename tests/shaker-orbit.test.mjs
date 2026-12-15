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
    function check(key) {
      near(platform.position, new Vector3().fromArray(track.values, key * 3))
      near(world(load).sub(world(platform)), payloadOffset)
      near(world(frame), fixed)
    }
    function stopped() {
      assert.deepEqual(platform.position, rest)
      assert.deepEqual(load.position, seat)
    }
    return { set, check, stopped, latch, group, load, platform, device }
  }
  const orbit = createShakerOrbit({ installed })
  return {
    installed,
    make,
    left: make('D1'),
    right: make('D3'),
    at: (ms, reduced = false) => orbit.sample(devices, ms, reduced),
  }
}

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
