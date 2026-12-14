import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, Group, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hw from '../src/flex/data/hardware.json' with { type: 'json' }
import { createGantry } from '../src/flex/visual/gantry.ts'
import { createProbeKit } from '../src/flex/visual/probeMotion.ts'
import { scanC2 } from '../src/flex/visual/probeScan.ts'
import { doorPoses } from '../src/flex/visual/door.ts'

const mm = (x, y, z) => new Vector3(x * 0.001, z * 0.001, -y * 0.001)
const near = (actual, expected, tolerance = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' != ' + expected)
const at = (a, b) => near(a.distanceTo(b), 0)
const url = (name) => new URL('../public/models/local/' + name + '.glb', import.meta.url)
const assets = [
  'device',
  'zLift',
  'jawLeft',
  'jawRight',
  'grip',
  'single50',
  'single1000',
  'eight50',
  'eight1000',
  'head200',
  'head1000',
  'ejector1',
  'ejector8',
  'ejector96',
  'col2',
]
const local = { skip: assets.every((n) => existsSync(url(n))) ? false : '需要本地主机及工具模型' }
const files = new Map()
const loader = new GLTFLoader().register(() => ({
  name: 'NO_TEXTURES',
  loadTexture: () => Promise.resolve(null),
}))
async function load() {
  for (const name of assets)
    if (!files.has(name)) {
      const data = await readFile(url(name))
      const model = (await loader.parseAsync(new Uint8Array(data).buffer, '')).scene
      model.name = name
      files.set(name, model)
    }
}

function fixture(part, mount) {
  function child(parent, key, offset = hw.mounts[key]) {
    const group = files.get(key)?.clone() ?? new Group()
    group.name = key
    if (offset) group.position.copy(mm(...offset))
    parent.add(group)
    return group
  }
  const root = new Group()
  root.position.set(-0.623, 0.55, 0.175)
  const device = child(root, 'device')
  doorPoses(device)(true)
  const x = child(child(root, 'gantry'), 'carriage')
  const left = child(child(x, 'leftLift'), 'left')
  const right = child(child(x, 'rightLift'), 'right')
  const ext = child(x, 'extension')
  const c2 = child(root, 'C2')
  child(c2, 'col2')
  const anchors = new Map([left, right, ext, c2].map((o) => [o.name, o]))
  const installed = new Map()
  function equip(slot, part) {
    const tool = new Group()
    tool.name = part
    tool.userData.slot = slot
    anchors.get(slot).add(tool)
    installed.set(slot + '-instance', tool)
    child(tool, part)
    return tool
  }
  const pipette = part === 'grip' ? 'head200' : part
  const tool = equip(part === 'grip' ? 'left' : mount, pipette)
  const head = pipette.startsWith('head')
  const ejector = child(tool, head ? 'ejector96' : pipette.startsWith('eight') ? 'ejector8' : 'ejector1')
  const grip = equip('extension', 'grip')
  const slide = child(grip, 'zLift')
  const front = child(grip, 'jawLeft', [19.5, -103.825, -183.3])
  const rear = child(grip, 'jawRight', [19.5, -44.825, -183.3])
  const machine = { root, installed, anchors }
  const rig = createGantry(machine)
  const setup = rig.motion(head && part !== 'grip' ? 'lower96' : 'front')
  setup.sample(setup.duration)
  const kit = createProbeKit(machine, rig)
  const motion = (a) => kit.motion(a, mount, part)
  const probe = () => root.getObjectByName('Calibration.Probe')
  return { root, rig, grip, front, rear, slide, device, ejector, kit, motion, probe }
}

function scan(setup, action) {
  const { rig, motion, probe } = setup
  const rest = { ...rig.read(), left: 0, right: 0 }
  const start = probe().position.clone()
  const move = motion(action)
  move.sample(0)
  at(probe().position, start)
  const path = []
  let raised = true
  let opening = 0
  for (let ms = 0; ms < move.duration; ms += 8) {
    move.sample(ms)
    const { x, y, z } = probe().position
    if (action !== 'calibrate')
      opening = Math.max(opening, (setup.front.position.z - setup.rear.position.z) * 1000)
    if (y > 0.00065) raised = true
    if (y < -0.00018 && raised) {
      raised = false
      path.push([x * 1000 - 228, -z * 1000 - 150])
    }
    if (action !== 'calibrate' && y < 0.01) {
      near((setup.front.position.z - setup.rear.position.z) * 1000, 60)
    }
  }
  assert.equal(path.length, 37)
  if (action !== 'calibrate') near(opening, 92)
  for (const [index, dx, dy] of [
    [0, 13, 13],
    [1, 8, 0],
    [2, 2, 0],
    [11, 0, 8],
    [21, -8, 0],
    [22, -6.5, 0],
    [29, 0, -8],
  ]) {
    near(path[index][0], dx)
    near(path[index][1], dy)
  }
  move.sample(move.duration)
  assert.deepEqual(rig.read(), rest)
  const end = probe().position.clone()
  move.sample(move.duration * 0.35)
  move.sample(Infinity)
  at(probe().position, end)
  assert.deepEqual(rig.read(), rest)
}
function play(setup, action) {
  const move = setup.motion(action)
  move.sample(move.duration)
}

test('C2 trajectory follows the translated, rotated machine without an asset pack', () => {
  const root = new Group(),
    c2 = new Group(),
    probe = new Group()
  root.position.set(0.9, 0.46, -0.12)
  root.rotation.y = 0.4
  c2.position.copy(mm(164, 107, 0))
  root.add(c2, probe)
  let pose = { x: 0, y: 0, left: -109.15, right: -109.15, extension: 0 }
  const tip = () => mm(-36 + pose.x, 84.5 + pose.y, 205.5 + pose.left)
  const rig = {
    read: () => ({ ...pose }),
    apply: (next) => {
      pose = next
    },
    align(mount, from, to) {
      assert.equal(mount, 'left')
      at(root.worldToLocal(from), mm(-36, 84.5, 96.35))
      at(root.worldToLocal(to), mm(228, 150, -0.25))
      return { x: 264, y: 65.5, left: -205.75, right: -205.75, extension: 0 }
    },
  }
  probe.position.copy(tip())
  const motion = () => scanC2({ anchors: new Map([['C2', c2]]), root }, rig, 'left', probe, tip, true)
  scan({ motion, rig, probe: () => probe }, 'calibrate')
  at(probe.position, mm(-36, 84.5, 205.5))
})

test('dock, primary nozzle, C2, service, dock on each Flex pipette', local, async () => {
  await load()
  for (const [part, mount] of [
    ['single50', 'left'],
    ['single1000', 'right'],
    ['eight50', 'left'],
    ['eight1000', 'right'],
    ['head200', 'left'],
    ['head1000', 'left'],
  ]) {
    const setup = fixture(part, mount)
    const { kit, device, ejector, probe } = setup
    const contact = device.getObjectByName('PROBE_CONTACT_PIN')
    assert.ok(contact.visible)
    const dock = device.getObjectByName('DOCK_LABEL_PROBE')
    play(setup, 'attachProbe')
    assert.ok(!contact.visible && dock.visible)
    const expected = part.startsWith('head')
      ? mm(-36, 84.5, 96.35)
      : mm(mount === 'left' ? -8 : 46, part.startsWith('eight') ? 94 : 88, 205.5)
    at(probe().position, expected)
    assert.ok(ejector.position.y > 0)
    scan(setup, 'calibrate')
    at(probe().position, part.startsWith('head') ? mm(-36, 84.5, 205.5) : expected)
    play(setup, 'removeProbe')
    near(ejector.position.y, 0)
    const copy = probe().getObjectByName('PROBE_CONTACT_PIN')
    assert.equal(copy.geometry, contact.geometry)
    copy.updateWorldMatrix(true, false)
    at(new Box3().setFromObject(copy).min, new Box3().setFromObject(contact).min)
    kit.dispose()
    assert.ok(contact.visible && !probe())
  }
})

test(
  'one real gripper pin follows the front jaw, rear jaw and returns to its seat, with 96 present',
  local,
  async () => {
    await load()
    const setup = fixture('grip', 'extension')
    const { kit, front, rear, slide, device, probe } = setup
    const pin = slide.getObjectByName('zLift_1')
    assert.equal(pin.material.name, 'R11_GRIPPER_PIN')
    play(setup, 'frontPin')
    assert.ok(!pin.visible && device.getObjectByName('PROBE_CONTACT_PIN').visible)
    at(probe().position, mm(123.55, 45.925, 154.025))
    scan(setup, 'calibrateFront')
    play(setup, 'rearPin')
    at(probe().position, mm(123.55, 121.425, 154.025))
    scan(setup, 'calibrateRear')
    near((front.position.z - rear.position.z) * 1000, 60)
    play(setup, 'storePin')
    at(new Box3().setFromObject(probe()).min, new Box3().setFromObject(pin).min)
    kit.dispose()
    assert.ok(pin.visible && !probe())
    near(front.position.z, 0.103825)
    near(rear.position.z, 0.044825)
  },
)

test(
  'cancel calibration mid-stroke restores the borrowed geometry and every changed local transform',
  local,
  async () => {
    await load()
    for (const grip of [false, true]) {
      const setup = fixture(grip ? 'grip' : 'head200', grip ? 'extension' : 'left')
      const { kit, front, rear, ejector, device, slide, probe, motion, rig } = setup
      play(setup, grip ? 'frontPin' : 'attachProbe')
      const move = motion(grip ? 'calibrateFront' : 'calibrate')
      move.sample(move.duration * 0.5)
      kit.dispose()
      kit.dispose()
      rig.reset()
      assert.ok(!probe())
      assert.ok(
        slide.getObjectByName('zLift_1').visible && device.getObjectByName('PROBE_CONTACT_PIN').visible,
      )
      near(front.position.z, 0.103825)
      near(rear.position.z, 0.044825)
      near(ejector.position.y, 0)
    }
  },
)

test(
  'guided views keep the actual probe in sight with the door open and both tools fitted',
  local,
  async () => {
    await load()
    for (const grip of [false, true]) {
      const { motion, probe, root, kit } = fixture(grip ? 'grip' : 'head200', grip ? 'extension' : 'left')
      const actions = grip
        ? ['frontPin', 'calibrateFront', 'rearPin', 'calibrateRear', 'storePin']
        : ['attachProbe', 'calibrate', 'removeProbe']
      for (const action of actions) {
        const move = motion(action)
        for (let sample = 0; sample <= 20; sample++) {
          const ms = (move.duration * sample) / 20
          move.sample(ms)
          root.updateMatrixWorld(true)
          const { offset, target } = move.view(ms)
          const eye = target.clone().add(offset)
          const point =
            grip && !action.startsWith('calibrate')
              ? probe().localToWorld(new Vector3(0, -0.000759, -0.012978))
              : probe()
                  .getWorldPosition(new Vector3())
                  .add(new Vector3(0, grip ? 0.006 : 0.025, 0))
          const distance = eye.distanceTo(point)
          const ray = new Raycaster(eye, point.sub(eye).normalize(), 0.007, distance - 0.001)
          const blocked = ray
            .intersectObject(root, true)
            .find((h) => h.object.visible && !probe().getObjectById(h.object.id))
          assert.ok(!blocked, action + ' ' + sample + ' blocked by ' + blocked?.object.name)
        }
      }
      kit.dispose()
    }
  },
)
