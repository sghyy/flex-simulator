import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, PerspectiveCamera, Vector3 } from 'three'
import { manualAction, driverFrame, grip, marker } from '../src/flex/visual/manualAction.ts'
import { deckHands } from '../src/flex/visual/deckHands.ts'
import { manualSequence, operatorControls } from '../src/manualSequence.ts'
import { Flex } from '../src/flex/api/flex.ts'

const point = new Vector3(0.232, -0.055, 0.083)
function setup(engine) {
  const state = { paused: false, changed: 0, station: null, door: 0, enabled: true, releases: 0 }
  const manual = manualAction(
    (t) => (state.door = t),
    () => point.clone(),
    () => state.changed++,
  )
  const guide = {
    observe(station) {
      state.station = station
      return 5
    },
    finish() {
      state.station = null
    },
  }
  const sequence = manualSequence(
    manual,
    guide,
    () => {},
    () => {},
    () => state.enabled,
    () => state.paused,
    undefined,
    engine && operatorControls(manual, engine).setDoor,
  )
  manual.release = () => state.releases++
  function settle() {
    for (let i = 0; i < 3; i++) sequence.held(20)
  }
  return { manual, state, sequence, settle }
}
const flush = () => new Promise((resolve) => setImmediate(resolve))
test('Maintenance starts from the committed axes and returns home without changing the window', () => {
  const { engine } = new Flex()
  const { manual } = setup(engine)
  const operator = operatorControls(manual, engine)
  const pose = { x: -125, y: -88, left: 0, right: 0, extension: -46 }
  engine.observe(1, pose)
  assert.deepEqual(operator.maintenanceStart(), pose)
  operator.maintenanceHome()
  assert.deepEqual(operator.maintenanceStart(), { x: 0, y: 0, left: 0, right: 0, extension: 0 })
  assert.equal(engine.motion.door, 1)
})
test('Manual and temporary installation windows commit endpoints, never sampled poses', () => {
  const { engine } = new Flex()
  const { manual, sequence, settle } = setup(engine)
  const operator = operatorControls(manual, engine)
  let ms = 0
  const tick = (count, paused = false) => {
    for (let i = 0; i < count; i++) manual.tick(ms += 100, paused)
  }
  operator.setDoor(true, true)
  tick(9)
  assert.ok(manual.openness > 0 && manual.openness < 1)
  tick(30, true)
  assert.equal(engine.motion.door, 0)
  assert.equal(engine.history.length, 0)
  tick(30)
  assert.equal(engine.motion.door, 1)
  operator.setDoor(false)
  sequence.begin(false)
  sequence.show(undefined, 'instrument')
  settle()
  assert.equal(manual.activate(), true)
  tick(10)
  sequence.finish(false)
  tick(30)
  assert.equal(manual.openness, 0)
  assert.equal(engine.motion.door, 0)
  assert.equal(engine.history.length, 2, 'Cancelled sweep must not publish a late endpoint')
  sequence.begin(false)
  sequence.skip()
  assert.equal(engine.motion.door, 1)
  sequence.finish(false)
  assert.equal(engine.motion.door, 0)
  sequence.begin(true)
  assert.equal(engine.motion.door, 1)
  sequence.finish(true)
  assert.equal(engine.motion.door, 1)
  assert.deepEqual(engine.history.map(row => row.commandType), [
    'simulator/openDoor', 'simulator/closeDoor', 'simulator/openDoor', 'simulator/closeDoor', 'simulator/openDoor',
  ])
})
test('Both grips stay on a supported part during a cable or pin hand-off and user wait', () => {
  for (const [kind, id, style] of [
    ['remove', '0-cables', 'bar'],
    ['connect', '1-cables', 'plug'],
    ['place', '1-pin', 'pinch'],
  ]) {
    const { manual, sequence, settle } = setup()
    manual.setDoor(true)
    sequence.begin(false)
    const frame = {
      marker: marker(kind, point, 0.05, id),
      grips: [grip(point, style, 1), grip(point.clone().addScalar(0.1), 'support', 1, -1)],
    }
    sequence.show(frame, 'instrument')
    assert.equal(manual.grips, frame.grips)
    settle()
    assert.equal(manual.grips, frame.grips)
    assert.equal(manual.activate(), true)
    assert.equal(manual.grips, frame.grips)
    sequence.finish()
    assert.equal(manual.grips.length, 0)
  }
})

test('Window recovery preserves the original open state and has no extra stops after skip', () => {
  const { manual, sequence, state, settle } = setup()
  manual.setDoor(true)
  sequence.begin(false)
  let resumed = 0
  const resume = () => resumed++
  assert.equal(sequence.restoreWindow(true, resume), false)
  assert.equal(sequence.restoreWindow(false, resume), true)
  settle()
  assert.ok(manual.busy)
  for (let t = 0; t < 2500; t += 100) manual.tick(t, false)
  settle()
  assert.equal(resumed, 1)
  assert.equal(state.door, 0)
  sequence.skip()
  assert.equal(sequence.restoreWindow(false, resume), false)
  sequence.finish()
})

test('Picking up, parking and reclaiming the driver never reserve two hands for one tool', async () => {
  const { manual, sequence, settle } = setup()
  const events = []
  manual.borrow = async () => { events.push('take') }
  manual.park = async () => { events.push('place') }
  manual.setDoor(true)
  sequence.begin(false)
  const cue = marker('loosen', point)
  const driver = driverFrame(new Group(), 0, 1, cue)
  sequence.show(driver, 'deckLeft')
  await flush()
  settle()
  assert.ok(manual.activate())
  sequence.show({ marker: marker('remove', point), grips: [] }, 'deckLeft')
  assert.equal(manual.prompt, undefined)
  await flush()
  settle()
  assert.equal(manual.borrowed, false)
  assert.ok(manual.activate())
  sequence.show({ ...driver, marker: marker('tighten', point) }, 'deckLeft')
  await flush()
  settle()
  assert.ok(manual.borrowed)
  assert.deepEqual(events, ['take', 'place', 'take'])
  sequence.finish()
})
test('Front window follows the actual elapsed sweep, stops while paused and reverses without a jump', () => {
  const { manual: m, state } = setup()
  m.setDoor(true, true)
  m.tick(0, false)
  m.tick(90, false)
  assert.ok(m.busy && state.door === 0)
  const reaching = m.grips[0].weight
  m.tick(150, true)
  assert.equal(m.grips[0].weight, reaching)
  assert.deepEqual(
    m.grips.map((g) => g.side),
    [-1, 1],
  )
  assert.ok(m.grips.every((g) => g.weight > 0 && g.weight < 1))
  assert.ok(Math.abs(m.grips[0].point.distanceTo(m.grips[1].point) - 0.188) < 1e-7)
  for (let t = 240; t <= 420; t += 90) m.tick(t, false)
  assert.equal(state.door, 0)
  assert.ok(m.grips.every(g => g.weight === 1 && g.phase === 'contact'))
  m.tick(520, false)
  const p = state.door
  assert.ok(p > 0 && p < 1)
  m.setDoor(false, true)
  m.tick(530, false)
  assert.equal(state.door, p)
  assert.equal(m.grips[0].weight, 1)
  for (let i = 1; i <= 4; i++) m.tick(530 + 100 * i, false)
  assert.equal(state.door, 0)
  assert.equal(m.grips[0].phase, 'release')
  for (let i = 5; i <= 7; i++) m.tick(530 + 100 * i, false)
  assert.equal(m.busy, false)
  assert.equal(m.grips.length, 0)
  assert.equal(state.door, 0)
})
test('Cancelling the reach before lifting leaves the hands at their current weight and eases out', () => {
  const { manual } = setup()
  manual.setDoor(true, true)
  manual.tick(0, false)
  manual.tick(110, false)
  const weight = manual.grips[0].weight
  manual.setDoor(false, true)
  assert.equal(manual.grips[0].weight, weight)
  for (let t = 120; t <= 520; t += 100) {
    manual.tick(t, false)
    assert.ok((manual.grips[0]?.weight ?? 0) <= weight)
    assert.equal(manual.openness, 0)
  }
  assert.ok(!manual.busy)
})
test('Point selection works on the active projected target and rejects clicks while paused or behind the eye', () => {
  const { manual: m, state, sequence, settle } = setup()
  const camera = new PerspectiveCamera(55, 1.8, 0.01, 10)
  camera.position.set(0.46, 0.67, 0.91)
  camera.lookAt(point)
  const frame = { marker: marker('place', point), grips: [] }
  sequence.begin(false)
  sequence.show(frame, 'deckLeft')
  assert.equal(m.prompt, undefined)
  settle()
  assert.equal(m.prompt.kind, 'open')
  assert.equal(m.hit(0, 0, camera), true)
  assert.equal(m.hit(0.7, 0, camera), false)
  camera.rotateY(Math.PI)
  assert.equal(m.hit(0, 0, camera), false)
  state.paused = true
  assert.equal(m.activate(), false)
  assert.equal(m.prompt.kind, 'open')
  state.paused = false
  assert.equal(m.activate(), true)
  assert.equal(m.activate(), false)
  for (let t = 0; t < 2500; t += 100) m.tick(t, false)
  settle()
  assert.equal(m.prompt.kind, 'place')
  assert.equal(m.activate(), true)
  sequence.show(frame, 'deckLeft')
  settle()
  assert.equal(m.prompt, undefined)
  assert.equal(sequence.held(10), false)
  sequence.finish()
})
test('Borrow a single driver from the bench, return it once, and ignore an aborted late callback', async () => {
  const { manual: m, state, sequence: s, settle } = setup()
  const tool = new Group()
  tool.scale.setScalar(0.001)
  tool.position.set(0.12, 0.13, 0.5)
  tool.rotation.x = Math.PI / 2
  const cue = marker('loosen', tool.position)
  const f = driverFrame(tool, (5 * Math.PI) / 2, 1, cue)
  assert.ok(f.grips[0].point.distanceTo(new Vector3(0.12, 0.13, 0.633)) < 1e-7)
  assert.ok(f.grips[0].axis.distanceTo(new Vector3(0, 0, 1)) < 1e-7)
  assert.ok(Math.abs(f.grips[0].twist) < 0.64)
  let signal, complete
  m.borrow = (sig) =>
    new Promise((resolve) => {
      signal = sig
      complete = resolve
    })
  m.setDoor(true)
  s.begin(false)
  s.show(f, 'deckLeft')
  await flush()
  assert.ok(m.borrowing && s.held(20))
  assert.equal(m.prompt, undefined)
  s.skip()
  assert.ok(signal.aborted)
  complete()
  await flush()
  settle()
  assert.ok(!m.prompt && !m.borrowing)
  s.finish()
  assert.equal(state.releases, 0)
  s.begin(false)
  s.show(f, 'deckLeft')
  await flush()
  complete()
  await flush()
  settle()
  assert.equal(m.prompt.kind, 'loosen')
  assert.ok(m.activate())
  tool.visible = true
  s.show(f, 'deckLeft')
  assert.equal(tool.visible, false)
  assert.ok(m.driverPose.point.distanceTo(tool.position) < 1e-7)
  assert.ok(m.driverPose.rotation.angleTo(tool.quaternion) < 1e-6)
  s.show({ ...f, marker: marker('tighten', tool.position) }, 'deckLeft')
  settle()
  assert.equal(m.prompt.kind, 'tighten')
  assert.ok(!m.borrowing)
  s.finish()
  s.finish()
  assert.equal(state.releases, 1)
  assert.ok(!m.driverPose && !m.prompt)
})
test('A missing drawer cannot stall the animation. Automatic or reduced-motion playback has no gates.', async () => {
  const { manual: m, state, sequence: s, settle } = setup()
  m.setDoor(true)
  const frame = { marker: marker('tighten', point), grips: [] }
  m.borrow = async () => {
    throw Error('unavailable')
  }
  s.begin(false)
  s.show(frame, 'instrument')
  await flush()
  settle()
  assert.equal(m.prompt.kind, 'tighten')
  s.finish()
  for (const reduce of [true, false]) {
    state.enabled = reduce
    s.begin(reduce)
    s.show(frame, 'instrument')
    assert.ok(!m.prompt && !m.borrowing && !s.held(100))
    s.finish()
  }
})
test('Both palms follow the moving module in world space even on the opposite side of the deck', () => {
  const module = new Group()
  const base = new Group()
  module.add(base)
  const hands = deckHands(module, new Group(), undefined, 'temperature', [], [], [])
  const pose = { leg: 0, motion: 'seat', progress: 0.53 }
  const one = hands(pose, false)
  assert.equal(one.grips.length, 2)
  assert.ok(Math.abs(one.grips[0].point.distanceTo(one.grips[1].point) - 0.2235) < 1e-7)
  module.position.set(0.41, 0.066, 0.111)
  base.rotation.y = Math.PI
  const other = hands(pose, true)
  assert.equal(other.marker.kind, 'remove')
  assert.ok(other.marker.point.distanceTo(new Vector3(0.38825, 0.081, 0.154)) < 1e-7)
  assert.ok(other.grips[0].point.x < other.grips[1].point.x)
})
