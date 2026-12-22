import { labwareModel } from '../src/flex/geometry/labwareLibrary.ts'
import { mountMould } from '../src/flex/visual/labwareMesh.ts'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, DoubleSide, Group, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hw from '../src/flex/data/hardware.ts'
import { home } from '../src/flex/motion/gantry.ts'
import { planGripperTransfer } from '../src/flex/motion/gripper.ts'
import { carryShape, intersectsSweep, shift } from './support/obstacles.ts'
import { change, localMm, parentOf, wares } from '../src/flex/runtime/assembly.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { buildModule, moduleFiles } from '../src/flex/visual/modules.ts'
import { projectJoint } from '../src/flex/visual/jointProjection.ts'

import { createMotionView } from '../src/flex/playback/motionView.ts'
import bounds from '../data/visual/carry.json' with { type: 'json' }

const deep = 'nest_96_wellplate_2ml_deep'
const flat = 'nest_96_wellplate_200ul_flat'
const tall = 'opentrons_10_tuberack_falcon_4x50ml_6x15ml_conical'
const mm = ([x, y, z]) => new Vector3(x / 1000, z / 1000, -y / 1000)
const world = (obj) => obj.getWorldPosition(new Vector3())
const near = (a, b) => assert.ok(a.distanceTo(b) < 1e-7, `${a.toArray()} != ${b.toArray()}`)
function tree(parts) {
  const devices = new Devices()
  let snapshot = {}
  for (const [slot, part] of Object.entries(parts)) snapshot = change(snapshot, { kind: 'set', slot, part })
  devices.reconcile(snapshot)
  return devices
}
const fileCache = new Map()
async function model(name) {
  if (!fileCache.has(name)) {
    const bytes = await readFile(new URL('../public/models/local/' + name + '.glb', import.meta.url))
    const loader = new GLTFLoader().register(() => ({
      name: 'NO_TEXTURES',
      loadTexture: () => Promise.resolve(null),
    }))
    const { scene, animations } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
    scene.animations = animations
    fileCache.set(name, scene)
  }
  return fileCache.get(name).clone()
}

async function scene(devices) {
  const root = new Group()
  root.position.set(2.5, 0.7, -0.6)
  root.rotation.y = 1.12
  function group(parent, name, coords = hw.mounts[name] ?? [0, 0, 0], object = new Group()) {
    object.name = name
    object.position.copy(mm(coords))
    parent.add(object)
    return object
  }
  const anchors = new Map(),
    installed = new Map()
  const carriage = group(group(root, 'gantry'), 'carriage')
  anchors.set('extension', group(carriage, 'extension'))
  for (const key of ['left', 'right']) anchors.set(key, group(group(carriage, key + 'Lift'), key))
  for (const row of 'ABCD') {
    for (const column of '123') anchors.set(row + column, group(root, row + column))
    const anchor = group(root, row + '4', hw.mounts[row + '3'])
    const marker = group(anchor, 'pick.' + row + '4')
    marker.userData.empty = !devices.at(row + '4')
    anchors.set(row + '4', anchor)
  }
  const state = devices.assembly
  for (const [slot, item] of Object.entries(state)) {
    const parent = parentOf(slot)
    const base = parent ? installed.get(state[parent].id) : anchors.get(slot)
    const mounted = group(base, item.part, localMm(state, slot))
    if (wares.has(item.part)) {
      const mould = labwareModel(item.part)
      mounted.add(mountMould(mould, new Map(await Promise.all(mould.files.map(async f => [f, await model(f)])))))
    }
    if (item.part === 'rack' || item.part === 'lid') mounted.add(await model(item.part))
    if (item.part === 'grip') {
      group(mounted, 'jawLeft', [19.5, -104.325, -183.3], await model('jawLeft'))
      group(mounted, 'jawRight', [19.5, -44.325, -183.3], await model('jawRight'))
      group(mounted, 'zLift')
    }
    mounted.userData.instance = item.id
    mounted.traverse((child) => (child.userData.slot = slot))
    installed.set(item.id, mounted)
  }
  return { root, anchors, installed }
}

test('scene envelopes contain the visible GLB meshes in reversed and moving fixture states', async () => {
  for (const [slot, part] of [
    ['D3', 'shaker'],
    ['D3', 'temperature'],
    ['D3', 'trash'],
    ['B1', 'cycler'],
    ['D3', 'reader'],
  ]) {
    const devices = tree({ [slot]: part })
    const fixture = devices.at(slot)
    const models = new Map()
    for (const key of moduleFiles(part, slot)) models.set(key, await model(key))
    const group = buildModule(part, slot, models)
    group.name = part
    group.position.copy(mm(hw.mounts[slot]))
    for (const open of [true, false]) {
      if (part === 'shaker') {
        devices.commit(fixture, { labware_latch_status: open ? 'open' : 'closed' })
        projectJoint(group, 'latch', +open)
      } else if (part === 'reader' || part === 'cycler') {
        devices.commit(
          fixture,
          part === 'reader' ? { is_lid_on: !open } : { lid_position: open ? 'open' : 'closed' },
        )
        projectJoint(group, 'lid', +open)
      }
      group.updateMatrixWorld(true)
      const envelope = bounds.modules[part]
      const boxes = (open && envelope.open || envelope.closed).map(b => {
        const reversed = slot[1] === '3' && ['shaker', 'temperature', 'trash'].includes(part)
        const box = shift(reversed ? [128-b[3], 86-b[4], b[2], 128-b[0], 86-b[1], b[5]] : b, hw.mounts[slot])
        return new Box3(mm([box[0], box[4], box[2]]), mm([box[3], box[1], box[5]])).expandByScalar(1e-7)
      })
      group.traverseVisible((o) => {
        if (!o.isMesh) return
        const bound = new Box3().setFromObject(o, true)
        if (bound.max.y <= 0) return
        assert.ok(
          boxes.some((box) => box.containsBox(bound)),
          o.name + ' in ' + part,
        )
      })
    }
  }
})

// Independent of the generator's triangle clipping: cast 35 rays through the
// visible paddle footprint. Measurements are in the moving object's own space.
function surfaceRange(scene, center) {
  scene.updateMatrixWorld(true)
  scene.traverse((o) => {
    if (o.isMesh) o.material.side = DoubleSide
  })
  const depths = []
  // Sample immediately inside the measured pad boundary. Even a 0.0001 mm
  // inset shifts both intersections on a tapered wall.
  const [x0,,z0,x1,,z1] = bounds.front.find(box => box[4] === 0)
  for (const dx of [x0+1e-7, -10, -5, 0, 5, 10, x1-1e-7])
    for (const dz of [z0+1e-7, -1, 0, 1, z1-1e-7]) {
      const ray = new Raycaster(mm([center[0] + dx, -200, center[2] + dz]), new Vector3(0, 0, -1))
      for (const hit of ray.intersectObject(scene, true)) depths.push(-hit.point.z * 1000)
    }
  return [Math.min(...depths), Math.max(...depths)]
}

function findPad(jaw) {
  let pad
  jaw.traverse((o) => {
    if (o.material?.name === 'R11_GRIPPER_PADDLE') pad = o
  })
  assert.ok(pad)
  return pad
}

test('visible paddle faces meet the real shell throughout lift, traverse and set-down, including recessed walls', async () => {
  const resin = 'ev_resin_tips_flex_96_labware'
  for (const part of [deep, flat, 'rack', 'lid', tall, resin]) {
    const nested = part === 'lid' || part === resin
    const pieces =
      part === resin
        ? { D1: 'ev_resin_tips_flex_short_adapter', 'D1+': resin, B3: 'ev_resin_tips_flex_tall_adapter' }
        : part === 'lid'
          ? { D1: 'rack', 'D1+': 'lid', B3: 'rack' }
          : { D1: part }
    const devices = tree({ extension: 'grip', ...pieces })
    const machine = await scene(devices)
    machine.root.rotation.y = 0
    const device = devices.at(nested ? 'D1+' : 'D1')
    const shell = machine.installed.get(device.id)
    const [x, min, max, z] = carryShape(part).contact
    const centerMm = [x, (min+max)/2, z]
    const [lo, hi] = surfaceRange(shell.children[0].clone(), centerMm)
    assert.ok(Math.abs((max-min) - (hi-lo)) < 0.0001, JSON.stringify({part,min,max,lo,hi,z}))
    const grip = machine.installed.get(devices.at('extension').id)
    const originalParent = shell.parent
    const source = machine.root.worldToLocal(world(shell)).multiplyScalar(1000)
    const plan = planGripperTransfer({
      start: home, source: [source.x, -source.z, source.y], destination: hw.mounts.B3,
      pickup: centerMm, widthMm: max-min, initialJawWidthMm: 60, hasHead: false,
    })
    const layout = {
      assembly: devices.assembly, modules: new Map(),
      wares: new Map([[device.id, {instance: device.id}]]),
    }
    const clip = createMotionView(machine, layout, {
      sample(ms) {
        const frame = plan.at(ms)
        return {
          ...frame, tips: {}, ejector: {}, missing: new Map(), readers: new Map(),
          objects: new Map([[device.id, {position: frame.positionMm, held: frame.hold === 'carried'}]]),
        }
      },
    })
    const front = findPad(grip.getObjectByName('jawLeft'))
    const rear = findPad(grip.getObjectByName('jawRight'))
    for (const stage of plan.stages) {
      if (stage.hold !== 'carried') continue
      for (let k = 0; k <= 20; k++) {
        clip.apply(stage.startMs + ((stage.endMs - stage.startMs) * k) / 20)
        machine.root.updateMatrixWorld(true)
        const frontBox = new Box3().setFromObject(front, true)
        const rearBox = new Box3().setFromObject(rear, true)
        const origin = world(shell)
        const center = origin.clone().add(mm(centerMm))
        for (const b of [frontBox, rearBox]) {
          const middle = b.getCenter(new Vector3())
          near(middle, center.clone().setZ(middle.z))
        }
        assert.ok(Math.abs((origin.z - frontBox.min.z) * 1000 - lo) < 0.0001, part)
        assert.ok(Math.abs((origin.z - rearBox.max.z) * 1000 - hi) < 0.0001, part)
      }
    }
    clip.apply(plan.duration)
    near(world(shell), machine.root.localToWorld(mm(hw.mounts.B3)))
    clip.apply(0)
    near(world(shell), machine.root.localToWorld(source.clone().multiplyScalar(0.001)))
    clip.dispose()
    assert.equal(shell.parent, originalParent)
    assert.equal(devices.byId(device.id), device)
  }
})

test('linear sweep detects a thin obstruction between frames and allows a tangent or diagonal miss', () => {
  const box = [-1, -1, -1, 1, 1, 1]
  const step = (end, fixed) => intersectsSweep(box, [0, 0, 0], end, fixed)
  assert.ok(step([1000, 0, 0], [512, -2, -2, 512.001, 2, 2]))
  assert.ok(step([-1000, 0, 0], [-512, -2, -2, -511, 2, 2]))
  assert.ok(!step([1000, 0, 0], [20, 1, 0, 21, 2, 1]))
  assert.ok(!step([1000, 1000, 0], [20, 400, 0, 21, 401, 1]))
  assert.ok(step([0, 0, 0], box))
})
