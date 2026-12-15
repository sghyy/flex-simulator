import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, Group, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hw from '../src/flex/data/hardware.json' with { type: 'json' }
import { doorPoses } from '../src/flex/visual/door.ts'
import { atServicePosition, createGantry, leg } from '../src/flex/visual/gantry.ts'

const mm = (x, y, z) => new Vector3(x / 1000, z / 1000, -y / 1000)
const position = (o) => o.getWorldPosition(new Vector3())
const near = (n, expected) => assert.ok(Math.abs(n - expected) < 1e-8, n + ' != ' + expected)
const at = (o, expected) => near(position(o).distanceTo(expected), 0)
const origin = { x: 0, y: 0, left: 0, right: 0, extension: 0 }
const front = { ...origin, x: -463.7, y: -323.3 }
const run = (rig, action) => {
  const move = rig.motion(action)
  move.sample(move.duration)
  return rig.read()
}

// Same axis split and scene wrappers as buildMachine. Keep the numerical
// checks independent of our local asset pack, then repeat on real geometry.
function fixture(models = {}) {
  function child(parent, name, offset = hw.mounts[name]) {
    const o = models[name] ?? new Group()
    o.name = name
    if (offset) o.position.copy(mm(...offset))
    parent.add(o)
    return o
  }
  const root = new Group()
  const y = child(root, 'gantry')
  const x = child(y, 'carriage')
  const l = child(child(x, 'leftLift'), 'left')
  const r = child(child(x, 'rightLift'), 'right')
  const e = child(x, 'extension')
  const anchors = new Map([l, r, e].map((o) => [o.name, o]))
  const grip = new Group()
  grip.name = 'grip'
  e.add(grip)
  const body = child(grip, 'grip')
  const slide = child(grip, 'zLift')
  const jaw = child(grip, 'jawLeft', [19.5, -103.825, -183.3])
  const rear = child(grip, 'jawRight', [19.5, -44.825, -183.3])
  const installed = new Map([['gripper-id', grip]])
  const rig = createGantry({ root, anchors, installed })
  return { root, anchors, installed, rig, l, r, e, body, slide, jaw, rear }
}

test('A new command or maintenance rig cannot rebase a displaced gripper slide', () => {
  const machine = fixture()
  const { rig, slide, jaw, rear } = machine
  const before = [slide, jaw, rear].map(position)
  rig.apply({ ...origin, extension: -65 })
  const next = createGantry(machine)
  next.apply(rig.read())
  for (const [i, group] of [slide, jaw, rear].entries()) at(group, before[i].clone().add(mm(0, 0, -65)))
  next.reset()
  for (const [i, group] of [slide, jaw, rear].entries()) at(group, before[i])
})

test('maintenance uses the left mount as reference for all three instruments', () => {
  const { rig, l, r, e } = fixture()
  at(l, mm(463.7, 433.3, 509.15))
  at(r, mm(517.7, 433.3, 509.15))
  at(e, mm(561.75, 481.05, 347.325))
  const move = rig.motion('front')
  assert.ok(move.view(0).offset.z > 0)
  move.sample(move.duration / 2)
  at(l, mm(231.85, 271.65, 509.15))
  move.sample(Infinity)
  assert.deepEqual(rig.read(), front)
  at(l, mm(0, 110, 509.15))
  at(r, mm(54, 110, 509.15))
  at(e, mm(98.05, 157.75, 347.325))
  move.sample(-1)
  assert.deepEqual(rig.read(), origin)
  move.sample(move.duration)
  assert.deepEqual(rig.read(), front)
})

test('installation gate checks every axis including the coupled right slide at 400 mm', () => {
  const { rig } = fixture()
  const entries = ['front', 'front96', 'lower96']
  for (const name of entries) {
    rig.reset()
    rig.setLinked(name === 'lower96')
    const p = run(rig, name)
    for (const mode of entries) assert.equal(atServicePosition(p, mode), mode === name)
    for (const axis of Object.keys(p)) {
      assert.ok(atServicePosition({ ...p, [axis]: p[axis] + 0.0099 }, name))
      assert.ok(!atServicePosition({ ...p, [axis]: p[axis] - 0.0101 }, name))
      assert.ok(!atServicePosition({ ...p, [axis]: NaN }, name))
    }
  }
})

test('home retracts right, left, extension, X, Y in order, even from a partial move', () => {
  const { rig } = fixture()
  const initial = { ...front, right: -60, left: -25, extension: -33 }
  rig.apply(initial)
  const move = rig.motion('home')
  const keys = ['right', 'left', 'extension', 'x', 'y']
  const seen = new Set()
  for (let i = 0; i <= 400; i++) {
    move.sample((i / 400) * move.duration)
    const p = rig.read()
    const moving = keys.find((k) => p[k] !== 0)
    if (!moving) continue
    seen.add(moving)
    for (const later of keys.slice(keys.indexOf(moving) + 1)) near(p[later], initial[later])
  }
  assert.deepEqual([...seen], keys)
  assert.deepEqual(rig.read(), origin)
  move.sample(0)
  assert.deepEqual(rig.read(), initial)
  rig.reset()
  assert.deepEqual(run(rig, 'home'), origin)
})

test('96-channel plate links both slides but never tilts them during a right-drive command', () => {
  const { rig, l, r, installed } = fixture()
  const move = rig.motion('front96')
  for (let i = 0; i <= 100; i++) {
    move.sample((i / 100) * move.duration)
    const p = rig.read()
    if (p.left < 0) {
      near(p.x, front.x)
      near(p.y, front.y)
    }
    if (p.right < 0) near(p.left, -210)
  }
  assert.deepEqual(rig.read(), { ...front, left: -210, right: -195 })
  at(l, mm(0, 110, 299.15))
  at(r, mm(54, 110, 314.15))
  rig.apply({ ...rig.read(), right: -210 })
  rig.setLinked(true)
  for (const action of ['plateReady', 'home', 'lower96', 'plateRelease']) {
    const motion = rig.motion(action)
    for (let i = 0; i <= 100; i++) {
      motion.sample((i / 100) * motion.duration)
      near(position(l).y, position(r).y)
      near(position(r).x - position(l).x, 0.054)
      if (action === 'plateReady' || action === 'plateRelease') {
        near(rig.read().x, front.x)
        near(rig.read().y, front.y)
      }
    }
    if (action === 'plateReady') {
      at(l, mm(0, 110, 400))
      at(r, mm(54, 110, 400))
      installed.set('head-id', { name: 'head200' })
    }
    if (action === 'lower96') {
      at(l, mm(0, 110, 400))
      installed.delete('head-id')
    }
  }
  assert.deepEqual(rig.read(), { ...front, left: -210, right: -210 })
  rig.setLinked(false)
  rig.apply({ ...rig.read(), right: -195 })
  assert.deepEqual(run(rig, 'lockCarriage'), { ...front, left: -210 })
  assert.deepEqual(run(rig, 'home'), origin)
})

test('align solves the selected tip against a world point without moving any part', () => {
  const { rig, root, l, r, jaw } = fixture()
  root.position.set(2, 3, -4)
  root.rotation.set(0.2, 1.1, -0.05)
  root.scale.set(0.8, 1.2, 1.4)
  for (const [mount, parent] of [
    ['left', l],
    ['right', r],
    ['extension', jaw],
  ]) {
    const tip = new Group()
    tip.position.set(0.016, -0.25, 0.006)
    parent.add(tip)
    rig.apply(front)
    const from = position(tip)
    const target = root.localToWorld(root.worldToLocal(from.clone()).add(mm(123, 83, -103)))
    const before = target.clone()
    const next = rig.align(mount, from, target)
    assert.deepEqual(rig.read(), front)
    at(tip, from)
    assert.deepEqual(target, before)
    near(next[mount], -103)
    near(next.x - front.x, 123)
    near(next.y - front.y, 83)
    rig.apply(next)
    at(tip, before)
    rig.reset()
  }
})

test('short strokes reach a triangular peak, long strokes respect axis limits', () => {
  assert.equal(leg(origin, origin, false), undefined)
  const short = leg(origin, { ...origin, left: -1.5 }, false)
  near(short.duration, 200)
  near(short.at(100).left, -0.75)
  for (const [k, v, loaded] of [
    ['extension', 50, false],
    ['left', 100, false],
    ['left', 35, true],
    ['x', 350, true],
    ['y', 300, false],
  ]) {
    const move = leg(origin, { ...origin, [k]: -250 }, loaded)
    const t = move.duration / 2
    near(move.at(t)[k] - move.at(t + 1)[k], v / 1000)
  }
})

const parts = ['gantry', 'carriage', 'leftLift', 'rightLift', 'grip', 'zLift', 'jawLeft', 'jawRight']
const url = (name) => new URL('../public/models/local/' + name + '.glb', import.meta.url)
const loader = new GLTFLoader().register(() => ({ name: 'NO_TEXTURES', loadTexture: async () => null }))
async function load(part) {
  const data = await readFile(url(part))
  return (await loader.parseAsync(new Uint8Array(data).buffer, '')).scene
}

test(
  'the orbit view keeps both mount points in frame and clear of the touchscreen on approach',
  {
    skip: existsSync(url('device')) ? false : '需要本地主机模型',
  },
  async () => {
    const device = await load('device')
    doorPoses(device)(true)
    const { rig, l, r } = fixture()
    const camera = new PerspectiveCamera(32, 1, 0.007, 18)
    const ray = new Raycaster()
    const move = rig.motion('front96')
    for (let i = 0; i <= 15; i++) {
      const t = (i / 15) * move.duration
      const { target, offset } = move.view(t)
      camera.position.copy(target).add(offset)
      camera.lookAt(target)
      camera.updateMatrixWorld(true)
      move.sample(t)
      for (const mount of [l, r]) {
        const point = position(mount)
        const ndc = point.clone().project(camera)
        assert.ok(Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z)) < 1)
        const to = point.sub(camera.position)
        ray.far = to.length()
        ray.set(camera.position, to.normalize())
        const hit = ray
          .intersectObject(device, true)
          .find(({ object }) => !/CLEAR|GLASS|VIEW_PC|FRONT_PMMA/.test(object.material.name))
        assert.equal(hit?.object.name, undefined)
      }
    }
  },
)

test(
  'real GLBs carry both jaws and slide independently of gripper housing and opening',
  {
    skip: parts.every((name) => existsSync(url(name))) ? false : '需要本地龙门架和夹爪模型',
  },
  async () => {
    const models = {}
    for (const part of parts) models[part] = await load(part)
    const { root, rig, body, slide, jaw, rear, l, r } = fixture(models)
    root.updateMatrixWorld(true)
    const center = (part) => new Box3().setFromObject(part, true).getCenter(new Vector3())
    const all = [l.parent, r.parent, body, slide, jaw, rear]
    const original = all.map(center)
    run(rig, 'front')
    for (const [i, part] of all.entries()) {
      near(center(part).distanceTo(original[i].clone().add(mm(-463.7, -323.3, 0))), 0)
    }
    jaw.position.z += 0.0165
    rear.position.z -= 0.0165
    const high = all.map(center)
    for (const extension of [-154, -12, 0, -123, -123, 0]) {
      rig.apply({ ...front, extension })
      for (const [i, part] of all.entries()) {
        near(center(part).distanceTo(high[i].clone().add(mm(0, 0, i < 3 ? 0 : extension))), 0)
      }
    }
  },
)
