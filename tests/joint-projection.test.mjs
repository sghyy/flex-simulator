import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { AnimationMixer, Box3, Group, LoopOnce, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { buildModule } from '../src/flex/visual/modules.ts'
import { projectJoint } from '../src/flex/visual/jointProjection.ts'
import { change, localMm } from '../src/flex/runtime/assembly.ts'
import hw from '../src/flex/data/hardware.ts'

async function load(name) {
  const loader = new GLTFLoader().register(() => ({
    name: 'NO_TEXTURES',
    loadTexture: () => Promise.resolve(null),
  }))
  const path = new URL(`../public/models/local/${name}.glb`, import.meta.url)
  const { scene, animations } = await loader.parseAsync(new Uint8Array(await readFile(path)).buffer, '')
  scene.name = name
  scene.animations = animations
  return scene
}

function make(part, slot, files) {
  const group = buildModule(part, slot, new Map(files.map((f) => [f.name, f])))
  group.name = part
  return group
}

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`)
const box = (node) => new Box3().setFromObject(node, true)
const point = ([x, y, z]) => new Vector3(x / 1000, z / 1000, -y / 1000)
const plate = 'opentrons_96_wellplate_200ul_pcr_full_skirt'
const ware = (name) => load('ware-' + name.replaceAll('_', '-'))
async function mount(group, slot, part) {
  const host = change({}, { kind: 'set', slot, part: group.name })
  const state = change(host, { kind: 'set', slot: slot + '+', part })
  const child = await ware(part)
  child.position.copy(point(localMm(state, slot + '+')))
  group.add(child)
  group.updateMatrixWorld(true)
  return child
}

test('热循环仪 · 两种板的真实顶面、压板和装饰销在开合、反向与卸载时保持接触边界', async (t) => {
  const group = make('cycler', 'B1', [await load('mod-cycler')])
  group.position.copy(point(hw.mounts.B1))
  const face = group.getObjectByName('LID_HEATED_FACE_MESH')
  const pins = ['01', '02'].map((i) => group.getObjectByName('LID_TRIM_PIN_' + i + '_MESH'))
  const projected = (phase) => {
    projectJoint(group, 'lid', phase)
    group.updateMatrixWorld(true)
    return [face, ...pins].map((node) => box(node).min.y)
  }
  const opened = projected(1)
  const empty = projected(0)
  for (const part of [plate, 'nest_96_wellplate_100ul_pcr_full_skirt']) {
    const load = await mount(group, 'B1', part)
    const height = box(load).max.y
    close(load.getObjectByName('boundstop').getWorldPosition(new Vector3()).y, height)
    const seat = load.position.clone()
    // A downward ray through either pin intersects a triangle of the plate,
    // ruling out a clearance hole at the apparent bounding-box overlap.
    for (const pin of pins) {
      const ray = box(pin).getCenter(new Vector3())
      ray.y = height + 0.01
      const hits = new Raycaster(ray, new Vector3(0, -1, 0)).intersectObject(load, true)
      assert.ok(hits.length)
      close(hits[0].point.y, height)
    }
    const frames = []
    let maximumStep = 0
    for (let k = 0; k <= 256; k++) {
      const i = 128 - Math.abs(128 - k)
      const heights = projected(i / 128)
      if (k <= 128) frames.push(heights)
      else heights.forEach((h, j) => close(h, frames[i][j]))
      for (const h of heights) assert.ok(h > height - 1e-7)
      if (i > 0)
        heights.forEach((h, j) => {
          maximumStep = Math.max(maximumStep, Math.abs(h - frames[i - 1][j]))
        })
      assert.deepEqual(load.position, seat)
    }
    assert.ok(maximumStep < 0.004)
    frames[0].forEach((h) => close(h, height))
    assert.ok(frames[1][0] > height)
    frames[128].forEach((h, j) => close(h, opened[j]))
    assert.ok(height > empty[0])
    t.diagnostic(part + ' face overlap removed (mm): ' + ((height - empty[0]) * 1000).toFixed(3))
    load.removeFromParent()
    projected(0).forEach((h, j) => close(h, empty[j]))
  }
})

test('相邻模块 · 热循环仪开盖、两侧振荡器锁扣与实际负载、邻位的扫掠间隙', async (t) => {
  const cycler = make('cycler', 'B1', [await load('mod-cycler')])
  cycler.position.copy(point(hw.mounts.B1))
  const hinge = cycler.getObjectByName('HEATED_LID_HINGE')
  const middle = await ware(plate)
  middle.position.copy(point(hw.mounts.C2))
  const center = box(middle)
  const source = await load('mod-shaker')
  let hingeGap = Infinity
  for (const slot of ['C1', 'C3']) {
    const shaker = make('shaker', slot, [source])
    shaker.position.copy(point(hw.mounts[slot]))
    const adapter = box(await mount(shaker, slot, 'opentrons_96_deep_well_adapter'))
    const jaws = ['INBOARD', 'OUTBOARD'].map((name) => shaker.getObjectByName('LATCH_' + name + '_JAW'))
    const module = box(shaker)
    let gap = Infinity
    for (let i = 0; i <= 128; i++) {
      projectJoint(shaker, 'latch', i / 128)
      shaker.updateMatrixWorld(true)
      for (const jaw of jaws) {
        const moving = box(jaw)
        assert.ok(!moving.intersectsBox(adapter))
        assert.ok(!moving.intersectsBox(center))
        gap = Math.min(gap, Math.max(moving.min.x - adapter.max.x, adapter.min.x - moving.max.x))
      }
      if (slot === 'C1') {
        projectJoint(cycler, 'lid', i / 128)
        cycler.updateMatrixWorld(true)
        const lid = new Box3().setFromObject(hinge)
        hingeGap = Math.min(hingeGap, module.min.z - lid.max.z)
      }
    }
    assert.ok(gap > 0)
    t.diagnostic(slot + ' latch / load X gap (mm): ' + (gap * 1000).toFixed(3))
  }
  assert.ok(hingeGap > 0)
  t.diagnostic('B1 lid / C1 AABB gap (mm): ' + (hingeGap * 1000).toFixed(3))
})

for (const [part, joint, expected, trackCount] of [
  ['cycler', 'lid', 'R10_TC_Lid_Open', 6],
  ['shaker', 'latch', 'R10_HS_Latch_Open', 2],
]) {
  test(`${part} · 绝对相位与 GLB 多轨一致，倒放、跳转与同型号实例隔离`, async () => {
    const model = await load('mod-' + part)
    const clip = model.animations.find((item) => item.name === expected)
    assert.equal(clip.tracks.length, trackCount)
    const reverse = model.animations.find((item) => item.name === expected.replace('Open', 'Close'))
    const group = make(part, part === 'cycler' ? 'B1' : 'C3', [model])
    const other = make(part, part === 'cycler' ? 'B1' : 'C1', [model])
    const mixer = new AnimationMixer(model)
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
    action.play()
    action.paused = true
    const values = (root, track) => {
      const [name, field] = track.name.split('.')
      return root.getObjectByName(name)[field].toArray()
    }
    projectJoint(other, joint, 0.29)
    const snapshot = clip.tracks.map((track) => values(other, track))
    for (const phase of [0, 0.18, 0.54, 1, 0.99, 0.54, 0, 1, 0.11, 0]) {
      projectJoint(group, joint, phase)
      action.time = clip.duration * phase
      mixer.update(0)
      for (const track of clip.tracks) {
        const actual = values(group, track)
        const reference = values(model, track)
        actual.forEach((v, i) => close(v, reference[i]))
        if (phase === 0 || phase === 1) {
          const reversed = reverse.tracks.find((item) => item.name === track.name)
          const offset = phase === 1 ? 0 : reversed.values.length - actual.length
          actual.forEach((v, i) => close(v, reversed.values[offset + i]))
        }
      }
    }
    assert.deepEqual(
      clip.tracks.map((track) => values(other, track)),
      snapshot,
    )
  })
}

test('读板仪 · 盖从检测座抬起、平移到第四列后落下，反向停靠不偏移', async () => {
  const group = make('reader', 'D3', await Promise.all(['mod-reader', 'mod-readerLid'].map(load)))
  const lid = group.getObjectByName('mod-readerLid')
  const dock = lid.position.clone()
  const seat = new Vector3(0.002, 0.00065, 0)
  group.position.set(1.8, 0.35, -1.1)
  group.rotation.y = 0.69
  projectJoint(group, 'lid', 0)
  close(lid.position.distanceTo(seat), 0)
  projectJoint(group, 'lid', 0.125)
  close(lid.position.x, seat.x)
  close(lid.position.y, seat.y + 0.025)
  projectJoint(group, 'lid', 0.5)
  close(lid.position.x, (seat.x + dock.x) / 2)
  close(lid.position.y, seat.y + 0.05)
  projectJoint(group, 'lid', 0.875)
  close(lid.position.x, dock.x)
  close(lid.position.y, dock.y + 0.025)
  group.rotation.y = -1.7
  for (const [phase, target] of [
    [1, dock],
    [0, seat],
    [1, dock],
  ]) {
    projectJoint(group, 'lid', phase)
    close(lid.position.distanceTo(target), 0)
  }
})

test('夹爪 · 全开度 60–92 mm，返回与越界时保持两侧中心', async () => {
  const group = new Group()
  group.name = 'grip'
  const [left, right] = await Promise.all(['jawLeft', 'jawRight'].map(load))
  left.position.set(0.0195, -0.1813, 0.074325 + 0.03)
  right.position.set(0.0195, -0.1813, 0.074325 - 0.03)
  group.add(left, right)
  for (const width of [92, 85.9, 72, 60, 44, 105, 60]) {
    projectJoint(group, 'jaws', width)
    close((left.position.z - right.position.z) * 1000, Math.min(92, Math.max(width, 60)))
    close((left.position.z + right.position.z) / 2, 0.074325)
    for (const jaw of [left, right]) {
      close(jaw.position.x, 0.0195)
      close(jaw.position.y, -0.1813)
    }
  }
  assert.throws(() => projectJoint(group, 'jaws', NaN), RangeError)
  assert.throws(() => projectJoint(group, 'latch', 1), /Unknown joint/)
  assert.throws(() => projectJoint(new Group().copy(group, false), 'jaws', 60), /Missing/)
  close((left.position.z - right.position.z) * 1000, 60)
})
