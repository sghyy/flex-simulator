import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Group, Vector3, Box3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { buildModule } from '../src/flex/visual/modules.ts'
import hw from '../src/flex/data/hardware.ts'
import { projectJoint } from '../src/flex/visual/jointProjection.ts'
import { readerTransfer } from '../src/flex/visual/readerTransfer.ts'
import { planReaderTransfer } from '../src/flex/motion/readerTransfer.ts'
import { connectRuntime } from '../src/flex/visual/connectRuntime.ts'

const files = new Map()
async function model(name) {
  if (!files.has(name)) {
    const loader = new GLTFLoader().register(() => ({
      name: 'NO_TEXTURES',
      loadTexture: () => Promise.resolve(null),
    }))
    const path = new URL(`../public/models/local/${name}.glb`, import.meta.url)
    const { scene } = await loader.parseAsync(new Uint8Array(await readFile(path)).buffer, '')
    scene.name = name
    files.set(name, scene)
  }
  return files.get(name).clone()
}
const mm = (x, y, z) => new Vector3(x / 1000, z / 1000, -y / 1000)
const world = (obj) => obj.getWorldPosition(new Vector3())
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`)

async function fixture(slot) {
  const root = new Group()
  root.rotation.y = 0.78
  root.position.set(1, 1.3, -0.4)
  function add(parent, name, part = new Group()) {
    part.name = name
    if (hw.mounts[name]) part.position.copy(mm(...hw.mounts[name]))
    parent.add(part)
    return part
  }
  const gantry = add(root, 'gantry', await model('gantry'))
  const carriage = add(gantry, 'carriage', await model('carriage'))
  const left = add(add(carriage, 'leftLift', await model('leftLift')), 'left')
  const right = add(add(carriage, 'rightLift', await model('rightLift')), 'right')
  const extension = add(carriage, 'extension')
  const grip = add(extension, 'grip')
  for (const key of ['grip', 'zLift', 'jawLeft', 'jawRight']) add(grip, key, await model(key))
  const front = grip.getObjectByName('jawLeft')
  const back = grip.getObjectByName('jawRight')
  front.position.copy(mm(19.5, -104.325, -183.3))
  back.position.copy(mm(19.5, -44.325, -183.3))
  await model('mod-reader')
  await model('mod-readerLid')
  const reader = add(add(root, slot), 'reader', buildModule('reader', slot, files))
  const installed = new Map([
    ['gripper-id', grip],
    ['reader-id', reader],
  ])
  const machine = { root, anchors: new Map([left, right, extension].map((o) => [o.name, o])), installed }
  const lid = reader.getObjectByName('mod-readerLid')
  return { machine, reader, grip, lid, front, back, carriage, gantry }
}

// R11's origin coincides with the middle of the pad's inward-facing plane.
// Measure that plane independently of the jaw node / clip coordinates.
function padCenter(jaw, front) {
  let paddle
  jaw.traverse((obj) => {
    if (obj.isMesh && obj.material.name === 'R11_GRIPPER_PADDLE') paddle = obj
  })
  const bounds = new Box3().setFromBufferAttribute(paddle.geometry.attributes.position)
  const contact = bounds.getCenter(new Vector3())
  contact.z = front ? bounds.min.z : bounds.max.z
  return () => paddle.localToWorld(contact.clone())
}

for (const slot of ['A3', 'B3', 'C3', 'D3']) {
  test(`${slot} · 夹爪随读板仪盖双向移动，任意时刻回放、复位`, async () => {
    const { machine, reader, grip, lid, front, back, gantry, carriage } = await fixture(slot)
    const contactFront = lid.getObjectByName('GRIPPER_FRONT_CONTACT_ANCHOR')
    const contactBack = lid.getObjectByName('GRIPPER_REAR_CONTACT_ANCHOR')
    const drop = lid.getObjectByName('GRIPPER_DROP_CENTER_ANCHOR')
    const leftPad = padCenter(front, true)
    const rightPad = padCenter(back, false)
    const moving = [gantry, carriage, grip.getObjectByName('zLift'), front, back]
    const home = moving.map((item) => item.position.clone())
    const atHome = () => moving.forEach((n, i) => near(n.position.distanceTo(home[i]), 0))
    for (const opening of [true, false]) {
      projectJoint(reader, 'lid', opening ? 1 : 0)
      const target = lid.position.clone()
      projectJoint(reader, 'lid', opening ? 0 : 1)
      const source = lid.position.clone()
      const plan = planReaderTransfer(slot, opening, 60, false)
      const motion = readerTransfer(machine, reader, grip, plan)
      assert.ok(motion.duration > 0 && Number.isFinite(motion.duration))
      let held = 0
      let dropped = false
      let previousX = source.x
      for (let ms = 0; ms < motion.duration; ms += 10) {
        motion.sample(ms)
        const width = leftPad().distanceTo(rightPad()) * 1000
        assert.ok(width >= 60 - 1e-5 && width <= 92 + 1e-5)
        assert.ok((opening ? 1 : -1) * (lid.position.x - previousX) > -1e-8)
        previousX = lid.position.x
        if (lid.position.y > source.y + 1e-7) {
          held++
          near(width / 1000, 0.0859)
          near(leftPad().distanceTo(world(contactFront)), 0)
          near(rightPad().distanceTo(world(contactBack)), 0)
        }
        if (Math.abs(lid.position.x - source.x) > 1e-7 && Math.abs(lid.position.x - target.x) > 1e-7) {
          near(front.position.y - home[3].y, -0.056)
          near(back.position.y - home[4].y, -0.056)
        }
        if (world(drop).distanceTo(leftPad().lerp(rightPad(), 0.5)) < 1e-7) dropped = true
        assert.equal(lid.parent, reader)
      }
      assert.ok(held > 100 && dropped)
      motion.sample(motion.duration)
      near(lid.position.distanceTo(target), 0)
      atHome()
      motion.sample(0.5 * motion.duration)
      const snapshot = [lid, ...moving].map((n) => n.position.clone())
      motion.reset()
      near(lid.position.distanceTo(source), 0)
      atHome()
      motion.sample(0.5 * motion.duration)
      ;[lid, ...moving].forEach((n, i) => near(n.position.distanceTo(snapshot[i]), 0))
      motion.sample(Infinity)
      near(lid.position.distanceTo(target), 0)
      atHome()
    }
  })
}

test('读板仪盖缺少已装配夹爪时拒绝移动', async () => {
  const { machine, reader, grip, lid } = await fixture('B3')
  machine.installed.delete('gripper-id')
  const pose = lid.position.clone()
  const plan = planReaderTransfer('B3', false, 60, false)
  assert.throws(() => readerTransfer(machine, reader, grip, plan), /mounted Flex gripper/)
  assert.deepEqual(lid.position, pose)
})

test('D3 · 从维护位归位后取盖，取消恢复原姿态，开爪入场连续', async (t) => {
  const { machine, lid, front, back, carriage, gantry } = await fixture('D3')
  const noop = () => {}
  const menu = {
    open: false,
    environment: 'lab',
    state: {
      D3: { id: 'reader-id', part: 'reader' },
      extension: { id: 'gripper-id', part: 'grip' },
    },
  }
  machine.manual = { openness: 0 }
  machine.screen = { refreshModules: noop, setModuleControls: noop }
  const old = globalThis.matchMedia
  globalThis.matchMedia = () => ({ matches: false })
  t.after(() => {
    if (old === undefined) delete globalThis.matchMedia
    else globalThis.matchMedia = old
  })
  const { flex, refresh } = connectRuntime(machine, menu, noop, noop, noop, noop)
  refresh()
  const { engine, robot } = flex
  const reader = flex.deck.D3.module
  const width = () => world(front).distanceTo(world(back)) * 1000
  const complete = async (action) => {
    engine.skip()
    await action
  }
  await complete(robot.maintenance('front'))
  await complete(robot.open_gripper_jaw())
  near(width(), 92)
  const moving = [lid, front, back, carriage, gantry]
  const initial = moving.map(world)
  for (const carrying of [false, true]) {
    const pending = reader.close_lid()
    if (carrying) {
      for (let n = 0; n < 1500 && world(lid).y <= initial[0].y + 0.01; n++) engine.tick(16)
      assert.ok(world(lid).y > initial[0].y + 0.01)
    } else engine.tick(100)
    engine.cancel()
    await assert.rejects(pending, { name: 'Cancelled' })
    moving.forEach((obj, i) => near(world(obj).distanceTo(initial[i]), 0))
    assert.equal(reader.is_lid_on, false)
    near(flex.gripper.state.jawWidthMm, width())
  }
  const closing = reader.close_lid()
  let pos = world(lid)
  let aperture = width()
  for (let n = 0; n < 1500 && engine.busy; n++) {
    engine.tick(16)
    const next = world(lid)
    const nextWidth = width()
    // 400 mm/s XY at 2x visual speed. Jaw dwell uses a 180 ms smoothstep.
    assert.ok(next.distanceTo(pos) < 0.013, 'lid jumped during transfer')
    assert.ok(Math.abs(nextWidth - aperture) < 4.3, 'jaw opening jumped')
    pos = next
    aperture = nextWidth
  }
  assert.equal(engine.busy, false)
  await closing
  assert.equal(reader.is_lid_on, true)
  near(width(), 60)
  near(robot.position.x, 0)
  near(robot.position.y, 0)
  await complete(robot.open_gripper_jaw())
  await complete(reader.close_lid())
  near(width(), flex.gripper.state.jawWidthMm)
})
