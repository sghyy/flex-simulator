import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { AnimationMixer, Group, LoopOnce, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { buildModule } from '../src/flex/visual/modules.ts'
import { projectJoint } from '../src/flex/visual/jointProjection.ts'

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
