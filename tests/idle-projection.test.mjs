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
  const menu = { state: app.scene.assembly, open: false }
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

function prime(app) {
  app.operator.begin()
  const move = app.operator.plan('front', false)
  move.commit()
  app.operator.end()
  return move.path.end
}

test('late display attachment restores committed axes, window and lamps', async t => {
  const app = createDevice({})
  const offset = prime(app)
  app.operator.door(true, done => done())
  await app.scene.setLights(false)
  const before = app.scene.motion
  const { runtime, machine, menu, lamps, check } = scene(t, app)
  runtime.refresh()
  check(offset)
  assert.equal(machine.manual.openness, 1)
  assert.equal(menu.open, true)
  assert.deepEqual(lamps, { strip: undefined, cabin: false, rails: false })
  assert.deepEqual(app.scene.motion, before)
})

test('active axes survive refresh, cancel restores the pose and idle home repairs a stale mesh', async t => {
  const app = createDevice({})
  const offset = prime(app)
  const { runtime, check, x } = scene(t, app)
  runtime.refresh()
  check(offset)
  const move = app.scene.home()
  app.scene.tick(90)
  const midway = x.position.x
  runtime.refresh()
  assert.equal(x.position.x, midway)
  assert.deepEqual(app.scene.pose, offset)
  app.scene.cancel()
  await assert.rejects(move, {name:'Cancelled'})
  check(offset)
  const finish = app.scene.home()
  app.scene.tick(Infinity)
  await finish
  check(origin)
  x.position.x = 1
  runtime.refresh()
  check(origin)
})

test('refresh leaves an active GLB lid at its sampled phase, cancellation restores the committed end', async t => {
  const app = createDevice({ B1: { id: 'cycler', part: 'cycler' } })
  const controller = app.scene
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
  controller.tick(950)
  const midway = point()
  assert.ok(midway.distanceTo(open) > 0.001)
  runtime.refresh()
  assert.ok(midway.distanceTo(point()) < 1e-8)
  controller.cancel()
  await assert.rejects(moving, { name: 'Cancelled' })
  assert.ok(open.distanceTo(point()) < 1e-8)
  const finish = app.toggle('cycler')
  controller.tick(Infinity)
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
  assert.equal(machine.manual.openness, 0)
  assert.equal(app.scene.blocked, false)
  assert.equal(app.scene.session, undefined)
  assert.notEqual(x.position.x, 0.13)
  let accept
  app.operator.door(true, finish => { accept = finish })
  machine.manual.previewDoor(0.7)
  runtime.refresh()
  assert.equal(machine.manual.openness, 0.7)
  accept()
  runtime.refresh()
  assert.equal(machine.manual.openness, 1)
})

test('a guided install projects the new latch at release and cancellation resets the first movement', async t => {
  const app = createDevice({})
  const { runtime, machine } = scene(t, app)
  const loader = new GLTFLoader().register(() => ({ name: 'NO_IMAGES', loadTexture: () => Promise.resolve(null) }))
  const asset = await readFile(new URL('../public/models/local/mod-shaker.glb', import.meta.url))
  const gltf = await loader.parseAsync(new Uint8Array(asset).buffer, '')
  gltf.scene.animations = gltf.animations
  const group = buildModule('shaker', 'C1', new Map([['mod-shaker', gltf.scene]]))
  group.name = 'shaker'
  const pose = () => {
    const matrices = []
    group.updateMatrixWorld(true)
    group.traverse(node => matrices.push(...node.matrix.elements))
    return matrices
  }
  app.operator.begin()
  const edit = app.operator.prepare({ C1: { id: 'new', part: 'shaker' } }, true)
  machine.root.add(group)
  machine.installed.set('new', group)
  edit.commit()
  edit.close()
  runtime.refresh()
  app.operator.end()
  const rest = pose()
  const action = app.toggle('new')
  app.scene.tick(470)
  assert.notDeepEqual(pose(), rest)
  app.scene.cancel()
  await assert.rejects(action, { name: 'Cancelled' })
  assert.deepEqual(pose(), rest)
  assert.equal(app.scene.devices.at('C1').state.labware_latch_status, 'unknown')
  assert.equal(app.scene.blocked, false)
})
