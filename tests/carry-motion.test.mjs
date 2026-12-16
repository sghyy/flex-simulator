import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, DoubleSide, Group, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hw from '../src/flex/data/hardware.ts'
import { planCarry } from '../src/flex/motion/carry.ts'
import { home } from '../src/flex/motion/gantry.ts'
import { jawCenterMm } from '../src/flex/motion/gripper.ts'
import { planReaderTransfer } from '../src/flex/motion/readerTransfer.ts'
import { intersectsSweep, obstacles } from '../src/flex/motion/obstacles.ts'
import { change, localMm, options, parentOf, wares } from '../src/flex/runtime/assembly.ts'
import pairs from './reference/legacy-pairs.json' with { type: 'json' }
import { Flex } from '../src/flex/api/flex.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { carry } from '../src/flex/visual/carry.ts'
import { buildModule, moduleFiles } from '../src/flex/visual/modules.ts'
import { projectJoint } from '../src/flex/visual/jointProjection.ts'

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
    if (wares.has(item.part)) mounted.add(await model(wares.get(item.part).model))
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

test('a carry closes before approaching directly from the last XY and retracts above the destination', () => {
  const devices = tree({ extension: 'grip', D1: deep })
  devices.commit(devices.at('extension'), { jawWidthMm: 92 })
  const start = { ...home, x: -141, y: -96 }
  const from = { ...start }
  const plan = planCarry(devices, devices.at('D1').id, 'B2', from)
  from.x = 0
  const first = plan.at(0)
  assert.deepEqual(first.pose, start)
  assert.equal(first.jawWidthMm, 92)
  assert.deepEqual(
    plan.stages.map((s) => s.phase),
    [
      'preclose',
      'approach',
      'open',
      'descend',
      'grasp',
      'lift',
      'carry',
      'lower',
      'release',
      'withdraw',
      'rest',
    ],
  )
  const approach = plan.stages[1]
  assert.deepEqual(plan.at(approach.startMs).pose, start)
  assert.equal(plan.at(approach.startMs).jawWidthMm, 60)
  for (const [pose, position] of [
    [plan.at(approach.endMs).pose, plan.fromMm],
    [plan.end, plan.toMm],
  ]) {
    assert.deepEqual([pose.left, pose.right, pose.extension], [0, 0, 0])
    for (const i of [0, 1])
      assert.ok(Math.abs(jawCenterMm(pose)[i] - position[i] - plan.centerMm[i]) < 1e-8)
  }
  const released = plan.stages.find((s) => s.phase === 'release')
  for (let t = released.startMs; t <= plan.duration; t += 10) {
    const frame = plan.at(t)
    assert.deepEqual([frame.pose.x, frame.pose.y], [plan.end.x, plan.end.y])
    assert.equal(frame.held, false)
    assert.equal(frame.parentId, 'B2')
  }
  assert.deepEqual(plan.at(Infinity).pose, plan.end)
  assert.equal(plan.at(Infinity).jawWidthMm, 60)
})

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
  const gripAtDrop = [world(front), world(back)]
  const inbound = planCarry(devices, device.id, 'D1', plan.end)
  assert.deepEqual(inbound.at(0).pose, plan.end)
  assert.equal(inbound.at(0).phase, 'open')
  const reverse = carry(machine, inbound)
  reverse.sample(reverse.duration / 2)
  reverse.reset()
  near(world(item), end)
  near(world(front), gripAtDrop[0])
  near(world(back), gripAtDrop[1])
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
  const back = carry(machine, planCarry(devices, rack.id, 'B1', plan.end))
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

test('a stale projection cannot move a remounted mesh on a late sample or unwind', async () => {
  const devices = tree({ extension: 'grip', D1: flat })
  const machine = await scene(devices)
  const item = machine.installed.get(devices.at('D1').id)
  const clip = carry(machine, planCarry(devices, devices.at('D1').id, 'B2'))
  clip.sample(clip.duration / 2)
  machine.anchors.get('C2').add(item)
  item.position.set(0, 0.01, 0)
  const after = world(item)
  assert.throws(() => clip.sample(clip.duration), /Stale carry/)
  assert.throws(() => clip.commit(), /Stale carry/)
  clip.reset()
  near(world(item), after)
})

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
      const boxes = obstacles(devices).map(({ box }) =>
        new Box3(mm([box[0], box[4], box[2]]), mm([box[3], box[1], box[5]])).expandByScalar(1e-7),
      )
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
  for (const dx of [-14.999, -10, -5, 0, 5, 10, 14.999])
    for (const dz of [-1.4999, -1, 0, 1, 1.4999]) {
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
    const plan = planCarry(devices, device.id, nested ? 'B3+' : 'B3')
    if (part === resin) assert.ok(plan.centerMm[2] > plan.nominalCenterMm[2])
    const clip = carry(machine, plan)
    const shell = machine.installed.get(device.id)
    const [lo, hi] = surfaceRange(shell.children[0].clone(), plan.centerMm)
    assert.ok(Math.abs(plan.widthMm - (hi - lo)) < 0.0001)
    assert.equal(plan.contactSource, 'mesh')
    if (part === 'rack' || part === flat) assert.ok(plan.nominalWidthMm > plan.widthMm)
    const grip = machine.installed.get(plan.gripId)
    const front = findPad(grip.getObjectByName('jawLeft'))
    const rear = findPad(grip.getObjectByName('jawRight'))
    for (const stage of plan.stages) {
      if (stage.hold !== 'carried') continue
      for (let k = 0; k <= 20; k++) {
        clip.sample(stage.startMs + ((stage.endMs - stage.startMs) * k) / 20)
        machine.root.updateMatrixWorld(true)
        const frontBox = new Box3().setFromObject(front, true)
        const rearBox = new Box3().setFromObject(rear, true)
        const origin = world(shell)
        const center = origin.clone().add(mm(plan.centerMm))
        for (const b of [frontBox, rearBox]) {
          const middle = b.getCenter(new Vector3())
          near(middle, center.clone().setZ(middle.z))
        }
        assert.ok(Math.abs((origin.z - frontBox.min.z) * 1000 - lo) < 0.0001, part)
        assert.ok(Math.abs((origin.z - rearBox.max.z) * 1000 - hi) < 0.0001, part)
      }
    }
    clip.sample(Infinity)
    const before = world(shell)
    clip.commit()
    near(world(shell), before)
    devices.reconcile(plan.next)
    assert.equal(devices.at(nested ? 'B3+' : 'B3'), device)
  }
})

test('every legacy mount can round-trip under its original identity or explicitly rejects a wide fixed adapter', () => {
  let moved = 0,
    rejected = 0
  for (const { setup, seat, placementsMm } of pairs)
    for (const part of Object.keys(placementsMm)) {
      // Prefer a bare destination. For carrier-specific shapes add another
      // compatible support, preserving offsets of the original fixture.
      const duplicate = (slot) => slot.replace(/^[CD]/, (row) => (row === 'D' ? 'C' : 'B'))
      const bare = options('B2').includes(part)
      const extra = bare
        ? {}
        : Object.fromEntries(Object.entries(setup).map(([slot, key]) => [duplicate(slot), key]))
      const to = bare ? 'B2' : duplicate(seat)
      const devices = tree({ extension: 'grip', ...setup, ...extra, [seat]: part })
      for (const slot of Object.keys(devices.assembly)) {
        const fixture = devices.at(slot)
        if (fixture.part === 'shaker') devices.commit(fixture, { labware_latch_status: 'open' })
      }
      const item = devices.at(seat)
      const atStart = devices.spatial.worldMm(item)
      if (part === 'adapter') {
        assert.throws(() => planCarry(devices, item.id, to), { name: 'CannotGripLabware' })
        assert.equal(devices.at(seat), item)
        rejected++
        continue
      }
      const outbound = planCarry(devices, item.id, to)
      devices.reconcile(outbound.next)
      assert.equal(devices.at(to), item)
      assert.deepEqual(devices.spatial.worldMm(item), outbound.toMm)
      const inbound = planCarry(devices, item.id, seat, outbound.end)
      assert.deepEqual(inbound.at(0).pose, outbound.end)
      devices.reconcile(inbound.next)
      assert.equal(devices.at(seat), item)
      assert.deepEqual(devices.spatial.worldMm(item), atStart)
      moved++
    }
  assert.deepEqual([moved, rejected], [167, 2])
})

test('carries and a lid transfer share one pose across cancellation and skipping', async () => {
  const flex = new Flex(tree({ extension: 'grip', D1: flat, B3: 'reader' }).assembly)
  const { engine } = flex
  const { devices } = engine
  const plate = devices.at('D1')
  const move = (destination) => engine.execute({ commandType: 'moveLabware', id: plate.id, destination })
  const outbound = planCarry(devices, plate.id, 'C2')
  await move('C2')
  assert.deepEqual(devices.pose, outbound.end)
  assert.equal(devices.at('C2'), plate)
  engine.setManualTime(true)
  const close = flex.deck.B3.module.close_lid()
  assert.deepEqual(engine.progress.pose, outbound.end)
  assert.equal(engine.progress.kind, 'reader')
  engine.skip()
  await close
  const reader = planReaderTransfer('B3', false, 60, false, outbound.end)
  assert.deepEqual(devices.pose, reader.end)
  const inbound = planCarry(devices, plate.id, 'D1', reader.end)
  const pending = move('D1')
  assert.equal(engine.progress.kind, 'carry')
  assert.deepEqual(engine.progress.pose, reader.end)
  engine.tick(inbound.stages.find((s) => s.phase === 'carry').startMs + 1)
  assert.equal(engine.progress.held, true)
  engine.pause()
  engine.cancel()
  await assert.rejects(pending, { name: 'Cancelled' })
  assert.deepEqual(devices.pose, reader.end)
  assert.equal(devices.at('C2'), plate)
  assert.equal(flex.gripper.state.jawWidthMm, 60)
  const retry = move('D1')
  engine.skip()
  await retry
  assert.deepEqual(devices.pose, inbound.end)
  assert.equal(devices.at('D1'), plate)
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

test('a neighbouring tall GLB blocks only intersecting carries, before clock, pose or holder changes', async () => {
  const layout = tree({ extension: 'grip', D1: tall, D2: tall }).assembly
  const flex = new Flex(layout)
  const { engine } = flex
  const device = engine.devices.at('D1')
  const before = flex.assembly,
    grip = engine.devices.at('extension')
  const aperture = grip.state.jawWidthMm,
    pose = engine.devices.pose,
    time = engine.now
  const move = (destination) => engine.execute({ commandType: 'moveLabware', id: device.id, destination })
  await assert.rejects(move('D3'), {
    name: 'CarryObstructed',
    cause: { phase: 'carry', moving: 'payload', slot: 'D2' },
  })
  assert.equal(flex.assembly, before)
  assert.equal(device.mount, 'D1')
  assert.equal(grip.state.jawWidthMm, aperture)
  assert.deepEqual(engine.devices.pose, pose)
  assert.equal(engine.now, time)
  assert.equal(engine.progress, undefined)
  assert.equal(engine.busy, false)
  await move('B1')
  assert.equal(engine.devices.at('B1'), device)
  await move('D1')
  assert.equal(engine.devices.at('D1'), device)
  // Same endpoints but a shorter payload clears this neighbour.
  const short = tree({ extension: 'grip', D1: deep, D2: tall })
  const plan = planCarry(short, short.at('D1').id, 'D3')
  const middle = plan.at(plan.stages.find((s) => s.phase === 'carry').startMs)
  const b = new Box3().setFromObject(await model(wares.get(tall).model), true)
  assert.ok(middle.positionMm[2] > b.max.y * 1000)
  assert.ok(Math.abs(obstacles(short).find((o) => o.slot === 'D2').box[5] - b.max.y * 1000) < 0.0001)
})
