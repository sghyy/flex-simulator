import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3, Group, InstancedMesh, Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hardware from '../src/flex/data/hardware.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { Engine } from '../src/flex/engine/engine.ts'
import { home } from '../src/flex/motion/gantry.ts'
import { planTip } from '../src/flex/motion/tip.ts'
import { planDiscard, surfacePreview } from '../src/flex/motion/preview.ts'
import { tipMotion, discardMotion, syncTipVisuals } from '../src/flex/visual/tip.ts'

const scene = {
  left: 'eight1000',
  extension: 'grip',
  B1: 'cycler',
  C1: 'shaker',
  D1: 'magnetic',
  C3: 'temperature',
  D3: 'chute',
  A3: 'reader',
  'B1+': 'opentrons_96_wellplate_200ul_pcr_full_skirt',
  'C1+': 'opentrons_96_pcr_adapter',
  'C3+': 'opentrons_96_well_aluminum_block',
  B2: 'nest_12_reservoir_15ml',
  D2: 'nest_96_wellplate_2ml_deep',
  C2: 'filter-200ul',
  B3: 'filter-200ul',
}
const full = { slot: 'B3', well: 'A1', nozzle: 'A1', layout: 'Full' }
const partial = { slot: 'C2', well: 'A1', nozzle: 'E1', layout: 'H1toE1' }
const single = { slot: 'C2', well: 'H1', nozzle: 'A1', layout: 'SingleA1' }
const chute = { destination: 'D3' }
function fixture(entries = scene) {
  const devices = new Devices()
  for (const [slot, part] of Object.entries(entries))
    devices.reconcile(change(devices.assembly, { kind: 'set', slot, part }))
  const engine = new Engine(devices)
  const tool = devices.at('left')
  const call = (commandType, params = {}) =>
    engine.execute({ commandType, id: tool.id, ...params })
  const held = () => devices.spatial.heldTips(tool)
  return { engine, devices, tool, call, held }
}

test('discard retires only the carried identities, return preserves them and restock is explicit', async () => {
  const { engine, devices, call, held } = fixture()
  const rack = devices.at('C2').labware
  const other = devices.at('B3').labware
  const original = rack.wells()[0].tip
  const untouched = rack.wells()[15].tip
  await call('pickUpTip', partial)
  assert.equal(held().length, 4)
  assert.equal(rack.tips().length, 92)
  assert.equal(engine.hasMissingTips, false)
  assert.throws(() => engine.resetTipRacks(), /TipsStillAttached/)
  await assert.rejects(call('dropTip', { destination: 'B2' }), { name: 'MissingOpenChute' })
  assert.equal(held().length, 4)
  await call('dropTip', chute)
  assert.equal(engine.hasMissingTips, true)
  assert.equal(held().length, 0)
  assert.equal(rack.tips().length, 92)
  assert.equal(original.valid, false)
  assert.equal(original.parent, undefined)
  assert.throws(() => original.worldMm(), /Unavailable tip/)
  await assert.rejects(call('pickUpTip', partial), { name: 'TipNotPresent' })
  await assert.rejects(call('dropTip', chute), { name: 'TipNotAttached' })
  const singleTip = rack.wells_by_name().H1.tip
  await call('pickUpTip', single)
  await call('dropTip', single)
  assert.equal(rack.wells_by_name().H1.tip, singleTip)
  for (const well of ['A1', 'A2']) {
    await call('pickUpTip', { ...full, well })
    await call('dropTip', chute)
  }
  assert.equal(other.tips().length, 80)
  const revision = engine.revision
  assert.equal(engine.resetTipRacks(), true)
  assert.equal(engine.revision, revision + 1)
  assert.equal(engine.resetTipRacks(), false)
  assert.equal(other.tips().length, 96)
  assert.equal(rack.tips().length, 96)
  assert.equal(original.valid, false)
  assert.notEqual(rack.wells()[0].tip.id, original.id)
  assert.equal(rack.wells()[15].tip, untouched)
  assert.equal(engine.hasMissingTips, false)
})

test('nested mesh visits preserve the final marker and retract only on the next action', async () => {
  const { ['B1+']: plate, ...base } = scene
  for (const slot of ['C1++', 'D1+', 'B1+', 'B2', 'D2']) {
    const { engine, devices, call, held } = fixture(slot.endsWith('+') ? { ...base, [slot]: plate } : scene)
    await call('pickUpTip', full)
    const start = devices.pose
    engine.setManualTime(true)
    const visit = call('moveToWell', { slot, well: 'A1', nozzle: 'A1' })
    assert.deepEqual(devices.pose, start)
    const ware = devices.at(slot).labware
    const surface = ware.worldMm()[2] + ware.sizeMm[2]
    while (engine.busy) {
      assert.notDeepEqual(devices.pose, home)
      engine.tick(30)
    }
    await visit
    const contact = devices.pose
    assert.ok(contact.left < 0)
    for (const { tip } of held()) {
      const hidden = (surface - tip.outletWorldMm()[2]) / tip.lengthMm
      assert.ok(hidden > 0 && hidden < 0.1)
    }
    const discard = call('dropTip', chute)
    assert.deepEqual(devices.pose, contact)
    engine.tick(30)
    assert.ok(devices.pose.left > contact.left)
    assert.equal(devices.pose.x, contact.x)
    assert.equal(devices.pose.y, contact.y)
    engine.skip()
    await discard
    assert.equal(held().length, 0)
  }
})

test('marker identity selects direct, local and global arcs across unrelated commands and cancellation', async () => {
  const { devices, engine, call } = fixture({ left: 'single50', D1: scene.D2, D2: scene.D2 })
  const visit = (slot, well) => call('moveToWell', { slot, well, nozzle: 'A1' })
  const route = () => engine.history.at(-1).motion.route
  await visit('D1', 'A1')
  assert.equal(route(), 'general-arc')
  const first = devices.pose
  assert.ok(first.left < 0)
  await engine.execute({ commandType: 'setRailLights', on: false })
  await engine.execute({ commandType: 'waitForDuration', durationMs: 100 })
  assert.deepEqual(devices.pose, first)
  const time = engine.now
  await visit('D1', 'A1')
  assert.equal(route(), 'direct')
  assert.equal(engine.now, time)
  engine.setManualTime(true)
  const aborted = visit('D2', 'A1')
  engine.tick(40)
  assert.ok(devices.pose.left > first.left)
  engine.cancel()
  await assert.rejects(aborted, { name: 'Cancelled' })
  assert.deepEqual(devices.pose, first)
  const local = visit('D1', 'A2')
  const frames = []
  while (engine.busy) {
    frames.push(devices.pose)
    engine.tick(10)
  }
  await local
  assert.equal(route(), 'in-labware-arc')
  const last = devices.pose
  const crest = Math.max(...frames.map(pose => pose.left))
  assert.ok(crest > first.left && crest < 0)
  assert.notEqual(first.x, last.x)
  assert.ok(frames.some(pose => pose.x !== first.x && pose.x !== last.x))
  for (const pose of frames) {
    if (pose.x !== first.x && pose.x !== last.x) assert.equal(pose.left, crest)
    assert.equal(pose.right, 0)
    assert.equal(pose.extension, 0)
  }
  const global = visit('D2', 'A1')
  engine.tick(50)
  engine.pause()
  const frozen = devices.pose
  engine.tick(500)
  assert.deepEqual(devices.pose, frozen)
  engine.resume()
  let highest = frozen.left
  while (engine.busy) {
    highest = Math.max(highest, devices.pose.left)
    engine.tick(10)
  }
  await global
  assert.equal(route(), 'general-arc')
  assert.ok(highest > crest)
  const end = devices.pose
  for (const slot of ['D1', 'D2']) {
    const command = visit(slot, 'A1')
    engine.skip()
    await command
  }
  assert.deepEqual(devices.pose, end)
})

test('missing or misaligned shells and unverified artwork retain the hover fallback', async () => {
  const { devices, tool, call, held } = fixture()
  const inspect = (slot, name = 'A1') =>
    surfacePreview(devices, tool, devices.at(slot).labware, name, 'A1', devices.pose)
  assert.equal(inspect('D2').contact, 'hover:no-tip')
  await call('pickUpTip', full)
  const partialMiss = inspect('D2', 'B1')
  assert.equal(partialMiss.contact, 'hover:misaligned')
  const ware = devices.at('D2').labware
  assert.ok(
    held().every(({ tip }) => tip.outletWorldMm(partialMiss.target)[2] > ware.worldMm()[2] + ware.sizeMm[2]),
  )
  assert.equal(inspect('C3+').contact, 'hover:unverified')
})

test('an XY-only home cannot drag a lowered visible shell sideways through a plate', async () => {
  const { devices, engine, call } = fixture()
  await call('pickUpTip', full)
  await call('moveToWell', { slot: 'D2', well: 'A1', nozzle: 'A1' })
  const before = devices.pose
  await assert.rejects(engine.execute({ commandType: 'home', homeAxes: ['x'] }), {
    name: 'TipPathObstructed',
  })
  assert.deepEqual(devices.pose, before)
  await engine.execute({ commandType: 'home', homeAxes: ['x', 'leftZ'] })
  assert.deepEqual(devices.pose, { ...before, left: 0, x: 0 })
})

test('switching instruments withdraws the old mount before moving the new one', async () => {
  const { devices, engine, call } = fixture({ left: 'single50', right: 'single1000', D2: scene.D2 })
  const marker = { slot: 'D2', well: 'A1', nozzle: 'A1' }
  await call('moveToWell', marker)
  const before = devices.pose
  engine.setManualTime(true)
  const switchTool = call('moveToWell', { ...marker, id: devices.at('right').id })
  let sawLateral = false
  while (engine.busy) {
    const pose = devices.pose
    if (pose.left < 0) {
      assert.equal(pose.x, before.x)
      assert.equal(pose.y, before.y)
      assert.equal(pose.right, 0)
    }
    if (pose.x !== before.x && pose.right === 0) sawLateral = true
    engine.tick(10)
  }
  await switchTool
  assert.ok(sawLateral)
  assert.equal(devices.pose.left, 0)
  assert.ok(devices.pose.right < 0)
  assert.equal(engine.history.at(-1).motion.route, 'general-arc')
  assert.deepEqual(engine.history.at(-1).motion.intent, { kind: 'retract', reason: 'tool' })
})

test('a neighbouring rack may interrupt a visit but cannot shift the selected marker', async () => {
  const { C2, ...clear } = scene
  async function inspect(layout) {
    const { devices, tool, call } = fixture(layout)
    await call('pickUpTip', { ...single, slot: 'B3' })
    return surfacePreview(devices, tool, devices.at('B2').labware, 'A1', 'A1', devices.pose)
  }
  const open = await inspect(clear)
  const blocked = await inspect(scene)
  assert.equal(open.contact, 'mesh-mouth')
  assert.equal(blocked.contact, 'hover:obstructed')
  assert.deepEqual(blocked.above, open.above)
  assert.ok(blocked.target.left > open.target.left)
  const { devices, call } = fixture()
  await call('pickUpTip', { ...single, slot: 'B3' })
  const before = devices.pose
  await assert.rejects(call('moveToWell', { slot: 'B2', well: 'A1', nozzle: 'A1' }), {
    name: 'TipPathObstructed',
  })
  assert.deepEqual(devices.pose, before)
})

test('cancellation before contact, paused settlement after contact, and stale discard are atomic', async () => {
  const { engine, devices, call, held, tool } = fixture()
  engine.setManualTime(true)
  const before = call('pickUpTip', full)
  engine.tick(50)
  engine.pause()
  assert.equal(engine.settleHandling(), false)
  engine.cancel()
  await assert.rejects(before, { name: 'Cancelled' })
  assert.equal(held().length, 0)
  const pickup = call('pickUpTip', full)
  while (engine.busy && !engine.progress.attached) engine.tick(20)
  engine.pause()
  assert.equal(engine.settleHandling(), true)
  await pickup
  assert.equal(held().length, 8)
  const cancel = call('dropTip', chute)
  while (engine.busy && engine.progress.attached) engine.tick(10)
  engine.pause()
  const frozen = engine.progress
  engine.tick(2000)
  assert.deepEqual(engine.progress, frozen)
  assert.throws(() => engine.resetTipRacks(), { name: 'DeviceBusy' })
  engine.cancel()
  await assert.rejects(cancel, { name: 'Cancelled' })
  assert.equal(held().length, 8)
  assert.equal(engine.hasMissingTips, false)
  const stale = planDiscard(devices, tool.id, 'D3', devices.pose)
  const discard = call('dropTip', chute)
  while (engine.busy && engine.progress.attached) engine.tick(20)
  engine.pause()
  assert.equal(engine.settleHandling(), true)
  await discard
  assert.equal(held().length, 0)
  assert.equal(engine.hasMissingTips, true)
  assert.throws(() => stale.commit(), /Changed attachment group/)
})

test('paused settlement completes a carried mesh or reader lid without submitting another action', async () => {
  for (const isLid of [false, true]) {
    const { devices, engine } = fixture({
      extension: 'grip',
      left: 'eight1000',
      A3: 'reader',
      B2: scene['B1+'],
    })
    engine.setManualTime(true)
    const pending = engine.execute(
      isLid
        ? { commandType: 'absorbanceReader/closeLid', id: devices.at('A3').id }
        : { commandType: 'moveLabware', id: devices.at('B2').id, destination: 'C2' },
    )
    while (engine.busy && engine.progress?.hold !== 'carried') engine.tick(30)
    engine.pause()
    assert.equal(engine.settleHandling(), true)
    await pending
    assert.equal(engine.history.length, 1)
    if (isLid) assert.equal(devices.at('A3').state.is_lid_on, true)
    else assert.equal(devices.at('C2').part, scene['B1+'])
  }
})

const mm = ([x, y, z]) => new Vector3(x, z, -y).multiplyScalar(0.001)
async function buildScene(tool, rack) {
  const root = new Group()
  const bind = (parent, point) => {
    const node = new Group()
    parent.add(node)
    if (point) node.position.copy(mm(point))
    return node
  }
  const y = bind(root, hardware.mounts.gantry)
  const x = bind(y, hardware.mounts.carriage)
  const anchors = new Map(
    ['left', 'right', 'extension'].map((name) => [
      name,
      bind(name === 'extension' ? x : bind(x), hardware.mounts[name]),
    ]),
  )
  const mounted = bind(anchors.get('left'))
  const ejector = bind(mounted)
  ejector.name = 'ejector8'
  const bytes = await readFile(new URL('../public/models/local/tip-filter-200ul.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  scene.updateMatrixWorld(true)
  const installed = new Map([[tool.id, mounted]])
  const rebuild = () => {
    installed.get(rack.id)?.removeFromParent()
    const source = bind(root, rack.worldMm())
    installed.set(rack.id, source)
    scene.traverse((o) => {
      if (!o.isMesh) return
      const batch = new InstancedMesh(o.geometry, o.material, 96)
      batch.name = 'tips.filter-200ul'
      hardware.seatsMm.forEach((v, i) =>
        batch.setMatrixAt(i, new Matrix4().makeTranslation(mm(v)).multiply(o.matrixWorld)),
      )
      source.add(batch)
    })
    root.updateMatrixWorld(true)
  }
  rebuild()
  const empty = () =>
    installed.get(rack.id).children.map((batch) =>
      Array.from({ length: 96 }, (_, i) => {
        const m = new Matrix4()
        batch.getMatrixAt(i, m)
        return m.determinant() ? null : i
      }).filter((i) => i !== null),
    )
  return { root, installed, anchors, mounted, ejector, rebuild, empty }
}

test('mounted GLB falls into the chute, all shell passes stay empty until restock even on a rebuilt rack', async () => {
  const { engine, devices, tool } = fixture()
  const rack = devices.at('B3').labware
  const machine = await buildScene(tool, rack)
  const pick = planTip(devices, tool.id, 'B3', 'A1', 'A1', true, 'Full', home)
  tipMotion(machine, pick).commit()
  pick.commit()
  const plan = planDiscard(devices, tool.id, 'D3', pick.end)
  const clip = discardMotion(machine, plan)
  const group = () => machine.mounted.getObjectByName('mounted-tips')
  const top = () => new Box3().setFromObject(group()).max.y
  clip.sample(plan.contactMs)
  const start = top()
  const entering = new Box3().setFromObject(group())
  const centre = entering.getCenter(new Vector3())
  // Cross-check against the opening in the shipped chute GLB, not a
  // planner-selected target. The instanced group starts above its rim.
  const bytes = await readFile(new URL('../public/models/local/mod-chute.glb', import.meta.url))
  const loader = new GLTFLoader().register(() => ({
    name: 'GEOMETRY_ONLY',
    loadTexture: () => Promise.resolve(null),
  }))
  const { scene: chute } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
  chute.position.copy(mm(hardware.mounts.D3))
  chute.updateMatrixWorld(true)
  const rim = new Box3().setFromObject(chute.getObjectByName('FRONT_COLLAR_CROSSBAR_MESH'), true)
  const baffle = new Box3().setFromObject(chute.getObjectByName('CONTINUOUS_INCLINED_BAFFLE_MESH'), true)
  assert.ok(entering.min.x > baffle.min.x && entering.max.x < baffle.max.x)
  assert.ok(entering.min.z > baffle.min.z && entering.max.z < rim.min.z)
  assert.ok(Math.abs(entering.min.y - rim.max.y) < 0.0005)
  assert.ok(Math.abs(machine.ejector.position.y - 0.0037) < 1e-8)
  const dropped = plan.contactMs + 65
  clip.sample(dropped)
  assert.ok(top() < start - 0.01)
  assert.equal(machine.ejector.position.y, 0)
  clip.sample(plan.clearMs - 0.1)
  const exiting = new Box3().setFromObject(group())
  assert.ok(exiting.min.z > baffle.max.z && exiting.max.y < baffle.min.y + 0.001)
  const delta = exiting.getCenter(new Vector3()).sub(centre)
  const last = plan.at(plan.clearMs - 0.1)
  assert.ok(Math.abs(delta.z - last.slideMm / 1000) < 1e-6)
  assert.ok(Math.abs(delta.y + last.fallMm / 1000) < 1e-6)
  clip.sample(plan.clearMs)
  assert.equal(group().visible, false)
  clip.reset()
  assert.equal(group().visible, true)
  assert.ok(Math.abs(machine.ejector.position.y - 0.0037) < 1e-8)
  clip.sample(plan.contactMs)
  assert.ok(Math.abs(top() - start) < 1e-8)
  const snapshot = plan.at(plan.contactMs - 1)
  clip.commit()
  plan.commit()
  assert.deepEqual(plan.at(plan.contactMs - 1), snapshot)
  assert.equal(group(), undefined)
  assert.equal(machine.ejector.position.y, 0)
  const hidden = Array.from({ length: 8 }, (_, i) => i)
  assert.deepEqual(machine.empty(), [hidden, hidden, hidden])
  machine.rebuild()
  syncTipVisuals(machine, devices)
  assert.deepEqual(machine.empty(), [hidden, hidden, hidden])
  engine.resetTipRacks()
  syncTipVisuals(machine, devices)
  assert.deepEqual(machine.empty(), [[], [], []])
})
