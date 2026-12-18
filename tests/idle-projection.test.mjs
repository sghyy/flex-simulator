import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createDevice } from '../src/app/device.ts'
import { connectRuntime } from '../src/flex/visual/connectRuntime.ts'
import { manualAction } from '../src/flex/visual/manualAction.ts'
import { buildModule } from '../src/flex/visual/modules.ts'
import hardware from '../src/flex/data/hardware.ts'

const noop = () => {}
const offset = { x: -67, y: -43, left: -12, right: -22, extension: 0 }
const origin = { x: 0, y: 0, left: 0, right: 0, extension: 0 }
function scene(t, app) {
  const match = globalThis.matchMedia
  globalThis.matchMedia = () => ({ matches: false })
  t.after(() => {
    if (match === undefined) delete globalThis.matchMedia
    else globalThis.matchMedia = match
  })
  const root = new Group()
  function child(parent) {
    const group = new Group()
    parent.add(group)
    return group
  }
  const y = child(root), x = child(y), left = child(x), right = child(x)
  const anchors = new Map([['left', child(left)], ['right', child(right)], ['extension', child(x)]])
  const manual = manualAction(noop, () => new Vector3(), noop)
  const lamps = {}
  const machine = {
    root, anchors, installed: new Map(), manual, setDoor: manual.setDoor,
    screen: { refreshRunSetup: noop, refreshModules: noop, bindDisplay: noop, setModuleControls: noop },
    syncLamps(on, _run, state) { lamps.strip = state; lamps.cabin = on },
  }
  const menu = { state: app.flex.assembly, open: false }
  const runtime = connectRuntime(app, machine, menu, noop, noop, noop, noop, on => { lamps.rails = on })
  const check = pose => {
    const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b)
    near(x.position.x * 1000, hardware.mounts.carriage[0] + pose.x)
    near(-y.position.z * 1000, hardware.mounts.gantry[1] + pose.y)
    near(left.position.y * 1000, pose.left)
    near(right.position.y * 1000, pose.right)
  }
  return { runtime, machine, menu, lamps, check, x, left }
}

test('late display attachment restores committed axes, front window and lamps without replaying commands', async t => {
  const app = createDevice({})
  const { engine } = app.flex
  engine.observe(1, offset)
  await engine.submit({ commandType: 'setRailLights', params: { on: false } })
  await engine.submit({ commandType: 'setStatusBar', params: { animation: 'updating' } })
  const before = engine.snapshot()
  const { runtime, machine, menu, lamps, check } = scene(t, app)
  runtime.refresh()
  check(offset)
  assert.equal(machine.manual.openness, 1)
  assert.equal(menu.open, true)
  assert.deepEqual(lamps, { strip: 'updating', cabin: false, rails: false })
  assert.deepEqual(engine.snapshot(), before)
  assert.equal(engine.history.length, 2)
})

test('skipped and idle home can repair stale meshes with no invented axis travel', async t => {
  const app = createDevice({})
  const { engine } = app.flex
  const { runtime, check, x, left } = scene(t, app)
  runtime.refresh()
  engine.observe(0, offset)
  await engine.submit({ commandType: 'home', params: { skipIfMountPositionOk: 'left' } })
  assert.equal(engine.history.at(-1).motion, undefined)
  assert.equal(engine.now, 0)
  check(offset)
  const move = engine.submit({ commandType: 'home', params: {} })
  engine.tick(90)
  check(engine.devices.pose)
  engine.pause()
  runtime.refresh()
  check(engine.devices.pose)
  for (const step of [120, 180, 260, 110]) {
    engine.step(step)
    assert.equal(engine.paused, true)
    check(engine.devices.pose)
    assert.deepEqual(engine.pose, offset)
  }
  engine.cancel()
  await assert.rejects(move, { name: 'Cancelled' })
  check(offset)
  const finish = app.flex.robot.home()
  engine.skip()
  await finish
  check(origin)
  x.position.x = 0
  left.position.y = -0.05
  const now = engine.now
  await engine.submit({ commandType: 'home', params: {} })
  check(origin)
  assert.equal(engine.now, now)
  assert.equal(engine.displayError, undefined)
})

test('paused front window projection survives refresh, rolls back on cancel and settles on skip', async t => {
  const app = createDevice({})
  const { engine, robot } = app.flex
  const { runtime, machine, menu } = scene(t, app)
  runtime.refresh()
  const open = robot.open_door()
  engine.tick(530)
  engine.pause()
  const midway = machine.manual.openness
  assert.ok(midway > 0 && midway < 1)
  runtime.refresh()
  assert.equal(machine.manual.openness, midway)
  assert.equal(engine.motion.door, 0)
  engine.step(80)
  assert.ok(machine.manual.openness > midway)
  engine.cancel()
  await assert.rejects(open, { name: 'Cancelled' })
  assert.equal(machine.manual.openness, 0)
  assert.equal(menu.open, false)
  const next = engine.submit({ commandType: 'simulator/openDoor', params: {} })
  engine.skip()
  await next
  assert.equal(machine.manual.openness, 1)
  assert.equal(menu.open, true)
  assert.equal(engine.motion.door, 1)
})

test('refresh leaves a paused GLB lid at its sampled phase, cancellation restores the committed end', async t => {
  const app = createDevice({ B1: { id: 'cycler', part: 'cycler' } })
  const { engine } = app.flex
  const { runtime, machine } = scene(t, app)
  const loader = new GLTFLoader().register(() => ({ name: 'NO_IMAGES', loadTexture: () => Promise.resolve(null) }))
  const asset = await readFile(new URL('../public/models/local/mod-cycler.glb', import.meta.url))
  const gltf = await loader.parseAsync(new Uint8Array(asset).buffer, '')
  gltf.scene.animations = gltf.animations
  const group = buildModule('cycler', 'B1', new Map([['mod-cycler', gltf.scene]]))
  group.name = 'cycler'
  machine.root.add(group)
  machine.installed.set('cycler', group)
  runtime.refresh()
  const face = group.getObjectByName('LID_HEATED_FACE_MESH')
  const point = () => face.getWorldPosition(new Vector3())
  const open = point()
  const moving = app.toggle('cycler')
  engine.tick(950)
  engine.pause()
  const midway = point()
  assert.ok(midway.distanceTo(open) > 0.001)
  runtime.refresh()
  assert.ok(midway.distanceTo(point()) < 1e-8)
  engine.cancel()
  await assert.rejects(moving, { name: 'Cancelled' })
  assert.ok(open.distanceTo(point()) < 1e-8)
  const finish = app.toggle('cycler')
  engine.skip()
  await finish
  const closed = point()
  assert.ok(closed.distanceTo(open) > 0.001)
  runtime.refresh()
  assert.ok(closed.distanceTo(point()) < 1e-8)
})

test('refresh during manual or maintenance ownership never takes over the operator preview', t => {
  const app = createDevice({})
  const { runtime, machine, x } = scene(t, app)
  runtime.refresh()
  app.operator.begin()
  x.position.x = 0.13
  machine.manual.previewDoor(0.4)
  runtime.refresh()
  assert.equal(x.position.x, 0.13)
  assert.equal(machine.manual.openness, 0.4)
  app.operator.end()
  let accept
  app.operator.door(true, finish => { accept = finish })
  machine.manual.previewDoor(0.7)
  runtime.refresh()
  assert.equal(machine.manual.openness, 0.7)
  accept()
  runtime.refresh()
  assert.equal(machine.manual.openness, 1)
})
