import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hw from '../src/flex/data/hardware.ts'
import { planCarry } from '../src/flex/motion/carry.ts'
import { change, localMm, parentOf } from '../src/flex/runtime/assembly.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { carry } from '../src/flex/visual/carry.ts'

const deep = 'nest_96_wellplate_2ml_deep'
const flat = 'nest_96_wellplate_200ul_flat'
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
    const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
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
    if (item.part === deep) mounted.add(await model('ware-nest-96-wellplate-2ml-deep'))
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

test('virtual carry uses the same plate grip marks as its GLB, independent of world camera and scaling', async () => {
  const devices = tree({ extension: 'grip', D1: deep, B2: 'magnetic' })
  const machine = await scene(devices)
  machine.root.scale.setScalar(1.3)
  const before = devices.assembly
  const device = devices.at('D1')
  const plan = planCarry(devices, device.id, 'B2+')
  const item = machine.installed.get(device.id)
  const grip = machine.installed.get(plan.gripId)
  const visual = carry(machine, plan)
  assert.equal(plan.source, 'model')
  const front = grip.getObjectByName('jawLeft'),
    back = grip.getObjectByName('jawRight')
  const start = world(item)
  const toWorld = (point) => machine.root.localToWorld(mm(point))
  const contactA = item.getObjectByName('GRIP_NEG_Y_FACE_ANCHOR')
  const contactB = item.getObjectByName('GRIP_POS_Y_FACE_ANCHOR')
  let carried = 0
  for (let ms = 0; ms < plan.duration; ms += 10) {
    visual.sample(ms)
    const frame = plan.at(ms)
    near(world(item), toWorld(frame.positionMm))
    assert.equal(item.parent, machine.anchors.get('D1'))
    assert.equal(devices.assembly, before)
    if (frame.held) {
      carried++
      assert.equal(frame.parentId, plan.gripId)
      near(world(contactA), world(front))
      near(world(contactB), world(back))
    }
  }
  assert.ok(carried > 100)
  assert.equal(plan.at(0).parentId, 'D1')
  assert.equal(plan.at(Infinity).parentId, devices.at('B2').id)
  visual.reset()
  near(world(item), start)
  assert.equal(item.userData.slot, 'D1')
  const end = toWorld(plan.toMm)
  visual.sample(Infinity)
  near(world(item), end)
  visual.commit()
  visual.commit()
  assert.equal(item.parent, machine.installed.get(devices.at('B2').id))
  near(world(item), end)
  assert.equal(item.userData.slot, 'B2+')
  assert.equal(devices.assembly, before)
  devices.reconcile(plan.next)
  assert.equal(devices.at('B2+'), device)
  assert.equal(devices.at('D1'), undefined)
  const reverse = carry(machine, planCarry(devices, device.id, 'D1'))
  reverse.sample(reverse.duration / 2)
  reverse.reset()
  near(world(item), end)
  assert.equal(item.userData.slot, 'B2+')
  reverse.commit()
  near(world(item), start)
})

test('clock-independent carrying preserves nested lid identity and fourth-column vacancy', async () => {
  const devices = tree({ extension: 'grip', B1: 'plain-200ul', 'B1+': 'lid', D3: 'staging' })
  const machine = await scene(devices)
  const rack = devices.at('B1'),
    lid = devices.at('B1+')
  const rackMesh = machine.installed.get(rack.id),
    lidMesh = machine.installed.get(lid.id)
  const marker = machine.anchors.get('D4').getObjectByName('pick.D4')
  const plan = planCarry(devices, rack.id, 'D4')
  const visual = carry(machine, plan)
  const before = world(lidMesh)
  assert.equal(plan.source, 'definition')
  for (const rate of [30, 60, 120]) {
    for (let i = 0; (i * 1000) / rate < plan.duration; i++) visual.sample((i * 1000) / rate)
    visual.sample(Infinity)
    assert.equal(lidMesh.parent, rackMesh)
    assert.equal(marker.userData.empty, true)
    visual.reset()
    near(before, world(lidMesh))
  }
  visual.commit()
  devices.reconcile(plan.next)
  assert.equal(devices.at('D4+'), lid)
  assert.equal(lidMesh.userData.slot, 'D4+')
  assert.equal(marker.userData.empty, false)
  const back = carry(machine, planCarry(devices, rack.id, 'B1'))
  back.commit()
  assert.equal(lidMesh.userData.slot, 'B1+')
  assert.equal(marker.userData.empty, true)
  near(world(lidMesh), before)
})

test('offset lid registration follows its visible rack-relative shell bounds', async () => {
  const devices = tree({ extension: 'grip', B1: 'rack', 'B1+': 'lid', C1: 'plain-50ul' })
  const plan = planCarry(devices, devices.at('B1+').id, 'C1+')
  const box = new Box3().setFromObject(await model('lid'), true)
  const center = mm(plan.centerMm)
  const bounds = box.getCenter(new Vector3())
  near(center, bounds.setY(center.y))
  assert.ok(Math.abs(plan.widthMm / 1000 - (box.max.z - box.min.z)) < 1e-7)
})

test('invalid targets and unavailable grips cannot publish a partial move', async () => {
  for (const [hardware, to, status, reason] of [
    ['reader', 'C3+', { is_lid_on: true }, 'ReaderLidClosed'],
    ['cycler', 'B1+', { lid_position: 'closed' }, 'ThermocyclerLidClosed'],
    ['shaker', 'D1+', { labware_latch_status: 'closed' }, 'HeaterShakerNotOpen'],
    ['shaker', 'D1+', { labware_latch_status: 'open', shakeSpeedRpm: 200 }, 'HeaterShakerNotOpen'],
  ]) {
    const slot = to.slice(0, 2)
    const devices = tree({ extension: 'grip', B2: flat, [slot]: hardware })
    const before = devices.assembly
    devices.commit(devices.at(slot), status)
    assert.throws(() => planCarry(devices, devices.at('B2').id, to), { name: reason })
    assert.equal(devices.assembly, before)
  }
  const unmounted = tree({ B1: deep })
  assert.throws(() => planCarry(unmounted, unmounted.at('B1').id, 'D1'), { name: 'GripperNotAttached' })
  const devices = tree({ extension: 'grip', B1: deep, D1: 'rack', D2: 'adapter' })
  assert.throws(() => planCarry(devices, 'missing', 'D1'), { name: 'LabwareNotLoadedError' })
  assert.throws(() => planCarry(devices, devices.at('B1').id, 'D1'), { name: 'InvalidDestination' })
  assert.throws(() => planCarry(devices, devices.at('D2').id, 'D3'), { name: 'CannotGripLabware' })
  const machine = await scene(devices)
  const plan = planCarry(devices, devices.at('B1').id, 'D3')
  const clip = carry(machine, plan)
  const item = machine.installed.get(plan.id)
  clip.sample(plan.duration / 2)
  machine.installed.delete(plan.gripId)
  assert.throws(() => clip.commit(), /Stale carry/)
  clip.reset()
  assert.equal(item.parent, machine.anchors.get('B1'))
  near(item.position, new Vector3())
})
