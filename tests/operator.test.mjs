import assert from 'node:assert/strict'
import test from 'node:test'
import { Euler, PerspectiveCamera, Vector3 } from 'three'
import { viewController } from '../src/world/camera.ts'
import { stepOnFloor } from '../src/world/operator.ts'

function fixture(mode = 'lab', index = 0) {
  globalThis.window = new EventTarget()
  globalThis.document = new EventTarget()
  const motion = { matches: false }
  globalThis.matchMedia = () => motion
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: document,
    style: {},
    clientHeight: 800,
    clientWidth: 1280,
    setPointerCapture() {},
    releasePointerCapture() {},
  })
  const camera = new PerspectiveCamera(32, 1.6, 0.007, 18)
  const view = viewController(
    camera,
    canvas,
    () => {},
    () => false,
  )
  view.enter(mode, index, index)
  const send = (type, props = {}) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), { pointerId: 1, isPrimary: true, button: 0 }, props),
    )
  return { view, camera, send, motion }
}
function samePosition(actual, expected) {
  assert.ok(actual.distanceTo(expected) < 1e-8, actual.toArray() + ' vs ' + expected.toArray())
}

function drag(send, dx = 100) {
  const start = { pointerType: 'mouse', pointerId: 1, clientX: 200, clientY: 120 }
  send('pointerdown', start)
  const end = { ...start, clientX: start.clientX + dx }
  if (dx) document.dispatchEvent(Object.assign(new Event('pointermove'), end))
  document.dispatchEvent(Object.assign(new Event('pointerup'), end))
}

test('gallery damping uses elapsed time and stops requesting frames once settled', (t) => {
  t.mock.method(performance, 'now', () => 1000)
  for (const steps of [1, 3, 10]) {
    const { view, camera, send } = fixture('show')
    const start = camera.quaternion.clone()
    drag(send)
    assert.ok(view.transitioning)
    const angle = ((2 * Math.PI * 100) / 800) * 0.61
    for (let i = 1; i <= steps; i++) assert.equal(view.animate(1000 + (85 * i) / steps), true)
    assert.ok(Math.abs(start.angleTo(camera.quaternion) - angle * (1 - Math.exp(-1))) < 1e-7)
    for (let i = 1; i <= 60; i++) view.animate(1085 + 16 * i)
    assert.equal(view.transitioning, false)
    assert.ok(Math.abs(start.angleTo(camera.quaternion) - angle) < 1e-7)
    const update = t.mock.method(view.controls, 'update')
    assert.equal(view.animate(2100), false)
    assert.equal(update.mock.callCount(), 0)
  }
})

test('a new grab, preset, environment or preference stops previous gallery movement', () => {
  const { view, camera, send, motion } = fixture('show')
  const wheel = () => send('wheel', { deltaY: -100, deltaMode: 0, clientX: 1, clientY: 1 })
  const p = camera.position.clone()
  wheel()
  wheel()
  samePosition(camera.position, p)
  assert.equal(view.animate(performance.now() + 45), true)
  const midway = camera.position.clone()
  assert.ok(midway.distanceTo(p) > 0.01)
  drag(send, 0)
  assert.equal(view.animate(Infinity), false)
  samePosition(camera.position, midway)
  wheel()
  view.enter('lab', 0)
  assert.equal(view.transitioning, false)
  view.enter('show', 0)
  samePosition(camera.position, midway)
  drag(send)
  view.set(1, true)
  assert.equal(view.transitioning, false)
  samePosition(camera.position, fixture('show', 1).camera.position)
  wheel()
  view.orbit(0)
  assert.equal(view.transitioning, false)
  const preset = camera.position.clone()
  wheel()
  assert.ok(camera.position.distanceTo(preset) > 0.01)
  assert.equal(view.transitioning, false)
  view.orbit(180)
  motion.matches = true
  wheel()
  assert.equal(view.transitioning, false)
})

test('gallery speed applies only to the showroom and wheel bursts preserve their full input', () => {
  for (const [percent, scale] of [
    [20, 0.5],
    [100, 1],
    [180, 1.5],
  ]) {
    const { view, camera, send } = fixture('show')
    view.orbit(500, percent, percent)
    assert.equal(view.controls.dampingMs, 180)
    assert.equal(view.controls.zoomSpeed, 0.77 * scale)
    const gaze = camera.quaternion.clone()
    drag(send)
    view.animate(Infinity)
    assert.ok(Math.abs(gaze.angleTo(camera.quaternion) - ((2 * Math.PI * 100) / 800) * 0.61 * scale) < 1e-7)
    const start = camera.position.distanceTo(view.controls.target)
    for (let i = 0; i < 3; i++) send('wheel', { deltaY: -100, deltaMode: 0 })
    view.animate(Infinity)
    const end = camera.position.distanceTo(view.controls.target)
    view.set(0, true)
    view.orbit(0, percent, percent)
    for (let i = 0; i < 3; i++) send('wheel', { deltaY: -100, deltaMode: 0 })
    assert.ok(end < start)
    assert.ok(Math.abs(camera.position.distanceTo(view.controls.target) - end) < 1e-7)
    view.enter('lab', 0, 4)
    assert.equal(view.controls.rotateSpeed, 0.61)
    assert.equal(view.controls.enableZoom, false)
  }
})

test('walking speed and turn sensitivity are independent, bounded and adjustable without a height change', () => {
  const { view, camera, send } = fixture()
  view.orbit(20, 150, 50)
  for (const [look, pace, angle, speed] of [
    [0, 200, 0.1, 1.5],
    [150, 50, 0.3, 0.5],
    [100, 100, 0.2, 1],
  ]) {
    view.roaming(157, false, look, pace)
    const gaze = camera.quaternion.clone()
    send('pointerdown', { clientX: 10, clientY: 20 })
    send('pointermove', { clientX: 110, clientY: 20 })
    send('pointerup')
    assert.ok(Math.abs(gaze.angleTo(camera.quaternion) - angle) < 1e-7)
    const eye = camera.position.clone()
    view.walk('d', true)
    view.animate(performance.now() + 100)
    view.walk('d', false)
    assert.ok(Math.abs(eye.distanceTo(camera.position) - 1.15 * 0.06 * speed) < 1e-7)
  }
})

test('walk, door, deck and read screen all preserve a single lens, including portrait', () => {
  const { camera, view } = fixture()
  for (const ratio of [1280 / 800, 390 / 844]) {
    camera.aspect = ratio
    view.set(0, true)
    view.fit(ratio, false)
    camera.updateMatrixWorld()
    for (const x of [-0.205, 0.669])
      for (const y of [-0.153, 0.72]) {
        const p = new Vector3(x, y, 0.1).project(camera)
        assert.ok(Math.abs(p.x) < 0.98 && Math.abs(p.y) < 0.98, p.toArray())
      }
    const lens = camera.getEffectiveFOV()
    for (const i of [1, 2, 3]) {
      view.set(i)
      const now = performance.now()
      for (let ms = 0, end = view.travelMs + 10; ms <= end; ms += 10) {
        view.animate(now + ms)
        assert.equal(camera.getEffectiveFOV(), lens)
        assert.equal(camera.position.y, view.eyeHeight)
        assert.ok(camera.position.z > 0.318)
      }
    }
    samePosition(camera.position, new Vector3(0.543528, view.eyeHeight, ratio < 0.94 ? 0.325 : 0.36))
    camera.updateMatrixWorld()
    const left = new Vector3(0.46229, 0.339, 0.09684).project(camera)
    const right = new Vector3(0.62477, 0.339, 0.09684).project(camera)
    assert.ok(left.x > -1 && right.x < 1 && right.x - left.x > 0.7)
  }
})

test('walking remains horizontal, cancels on release, panel, blur or guide, and does not run in orbit', () => {
  const { camera, view } = fixture()
  view.roaming(157, false)
  assert.equal(view.walk('4', true), false)
  const eye = camera.position.clone()
  assert.equal(view.walk('D', true), true)
  view.walk('w', true)
  const t = performance.now() + 100
  assert.equal(view.animate(t), true)
  assert.ok(camera.position.x > eye.x && camera.position.z < eye.z)
  assert.ok(Math.abs(camera.position.y - eye.y) < 1e-12)
  assert.ok(Math.abs(eye.distanceTo(camera.position) - 1.15 * 0.06) < 1e-8)
  view.walk('w', false)
  view.walk('d', false)
  const stopped = camera.position.clone()
  assert.equal(view.animate(t + 100), false)
  samePosition(camera.position, stopped)
  for (const cancel of [
    view.halt,
    () => window.dispatchEvent(new Event('blur')),
    () => document.dispatchEvent(new Event('visibilitychange')),
  ]) {
    view.walk('s', true)
    cancel()
    assert.equal(view.animate(t + 200), false)
  }
  view.walk('a', true)
  const target = new Vector3(0.2, 0.3, 0)
  const offset = new Vector3(0.1, 0.1, 0.2)
  view.inspect(target, offset, true)
  assert.equal(view.animate(t + 300), false)
  samePosition(camera.position, target.clone().add(offset).setY(view.eyeHeight))
  samePosition(view.controls.target, target)
  for (const i of [4, 5]) {
    view.set(i, true)
    assert.equal(view.controls.enabled, true)
    assert.equal(view.controls.enableZoom, false)
    assert.equal(view.walk('d', true), false)
  }
  view.enter('show', 5)
  assert.equal(view.controls.enableZoom, true)
  assert.equal(view.walk('d', true), false)
})

test('thumbstick preserves analogue pace, caps diagonals and shares keyboard motion without double speed', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const { view, camera } = fixture()
  view.roaming(165, false, 100, 125)
  const stride = 1.15 * 1.25 * 0.04
  const step = (magnitude) => {
    const eye = camera.position.clone()
    assert.equal(view.animate((now += 40)), true)
    assert.ok(Math.abs(camera.position.distanceTo(eye) - stride * magnitude) < 1e-8)
    assert.equal(camera.position.y, view.eyeHeight)
    return camera.position.clone().sub(eye)
  }
  view.stick(0, 0)
  assert.equal(view.index, 0)
  assert.equal(view.animate(now), false)
  assert.ok(view.stick(0, -0.5))
  assert.ok(step(0.5).z < 0)
  view.stick(0.3, 0.4)
  const diagonal = step(0.5)
  assert.ok(diagonal.x > 0 && diagonal.z > 0)
  view.stick(-1, -1)
  assert.ok(step(1).x < 0)
  view.walk('w', true)
  step(1)
  view.stick(0, 0)
  step(1)
  view.stick(0, 1)
  step(0)
  view.walk('w', false)
  assert.ok(step(1).z > 0)
  view.stick(Number.NaN, 1)
  assert.equal(view.animate(now + 40), false)
  const before = camera.position.clone()
  view.stick(0, 0.5)
  now += 20
  view.stick(0, 1)
  now += 30
  view.stick(0, 0)
  assert.ok(Math.abs(before.distanceTo(camera.position) - stride) < 1e-8)
  assert.equal(view.animate(now + 40), false)
})

test('the second thumb can look while walking. Releasing either finger keeps the other active', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const { view, camera, send } = fixture()
  const swipe = (type, clientX, pointerId = 2) =>
    send(type, { pointerType: 'touch', isPrimary: false, pointerId, clientX, clientY: 100 })
  const gaze = camera.quaternion.clone()
  view.stick(0, -1)
  swipe('pointerdown', 100)
  swipe('pointermove', 103)
  swipe('pointerdown', 140, 3)
  swipe('pointermove', 180, 3)
  swipe('pointercancel', 180, 3)
  assert.ok(camera.quaternion.equals(gaze))
  swipe('pointermove', 200)
  assert.ok(Math.abs(gaze.angleTo(camera.quaternion) - 0.3) < 1e-7)
  const start = camera.position.clone()
  const direction = camera.getWorldDirection(new Vector3()).setY(0).normalize()
  view.animate((now += 40))
  assert.notEqual(camera.position.y, view.eyeHeight)
  const delta = camera.position.clone().sub(start).setY(0)
  samePosition(delta, direction.multiplyScalar(1.15 * 0.04))
  view.stick(0, 0)
  const stopped = camera.position.clone()
  assert.equal(camera.position.y, view.eyeHeight)
  swipe('pointermove', 250)
  assert.ok(Math.abs(gaze.angleTo(camera.quaternion) - 0.45) < 1e-7)
  assert.equal(view.animate(now + 40), false)
  samePosition(camera.position, stopped)
  view.stick(1, 0)
  swipe('pointercancel', 250)
  swipe('pointermove', 350)
  assert.equal(view.animate((now += 40)), true)
  assert.ok(Math.abs(gaze.angleTo(camera.quaternion) - 0.45) < 1e-7)
  swipe('pointerdown', 350)
  swipe('lostpointercapture', 350)
  swipe('pointermove', 450)
  assert.ok(Math.abs(gaze.angleTo(camera.quaternion) - 0.45) < 1e-7)
  view.stick(0, 0)
})

test('thumbstick respects the worktop and room, and clears on loss of focus, settings, guides and mode changes', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const { view, camera } = fixture()
  view.standAt(new Vector3(0, 0, 1), new Vector3(0, view.eyeHeight, 0), true)
  for (const [y, edge] of [[-1, 0.4], [1, 2.12]]) {
    view.stick(0, y)
    for (let i = 0; i < 60; i++) view.animate((now += 40))
    samePosition(camera.position, new Vector3(0, view.eyeHeight, edge))
    view.stick(0, 0)
  }
  for (const interrupt of [
    view.halt,
    () => window.dispatchEvent(new Event('blur')),
    () => document.dispatchEvent(new Event('visibilitychange')),
    () => document.dispatchEvent(new Event('fullscreenchange')),
    () => document.dispatchEvent(new Event('pointerlockchange')),
    () => view.standAt(new Vector3(0, 0, 1), new Vector3(0, view.eyeHeight, 0), true),
  ]) {
    view.stick(1, 0)
    view.animate((now += 40))
    interrupt()
    assert.equal(view.animate((now += 40)), false)
    assert.equal(camera.position.y, view.eyeHeight)
  }
  view.stick(1, 0)
  view.lock(true)
  assert.equal(view.stick(0, -1), false)
  view.lock(false)
  assert.equal(view.animate((now += 40)), false)
  view.stick(-1, 0)
  view.aimEnabled(false)
  assert.equal(view.stick(0, -1), false)
  view.aimEnabled(true)
  assert.equal(view.animate((now += 40)), false)
  view.stick(0, -1)
  view.set(4, true)
  assert.equal(view.stick(1, 0), false)
  view.enter('show', 4)
  assert.equal(view.stick(0, 1), false)
  view.enter('lab', 0)
  assert.equal(view.animate((now += 40)), false)
})

test('click preserves camera, drag rotates in place and wheel leaves eye position unchanged', () => {
  const { camera, view, send } = fixture()
  const eye = camera.position.clone()
  const before = camera.quaternion.clone()
  let starts = 0
  view.controls.addEventListener('start', () => starts++)
  send('pointerdown', { clientX: 100, clientY: 80 })
  send('pointermove', { clientX: 101, clientY: 81 })
  send('pointerup')
  assert.equal(starts, 0)
  send('pointerdown', { clientX: 100, clientY: 80, button: 2 })
  send('pointermove', { clientX: 220, clientY: 50 })
  send('pointerup')
  assert.equal(starts, 1)
  samePosition(camera.position, eye)
  assert.ok(before.angleTo(camera.quaternion) > 0.23)
  send('wheel', { deltaY: -100, deltaMode: 0 })
  samePosition(camera.position, eye)
  assert.equal(view.animate(performance.now() + 500), false)
})

test('each room preserves its own pose; reading the screen returns to the exact previous stance', () => {
  const { camera, view, send } = fixture('show', 2)
  const deck = camera.position.clone()
  assert.equal(view.enter('lab', 2), 0)
  view.walk('D', true)
  view.animate(performance.now() + 48)
  view.walk('D', false)
  const eye = camera.position.clone(),
    target = view.controls.target.clone()
  assert.equal(view.enter('show', -1), 2)
  samePosition(camera.position, deck)
  assert.equal(view.enter('lab', 2), -1)
  samePosition(camera.position, eye)
  view.set(3)
  view.animate(Infinity)
  view.lock(true)
  view.standAt(new Vector3(0.22, 0.45, 0.72), new Vector3(0.22, 0.24, -0.16), true)
  view.standAt(new Vector3(0.545, 0.345, 0.34), new Vector3(0.54, 0.345, 0.096), true, 3)
  view.lock(false)
  assert.equal(view.returnToOperator(), -1)
  view.animate(Infinity)
  samePosition(camera.position, eye)
  samePosition(view.controls.target, target)
  const first = fixture('lab', 3)
  assert.equal(first.view.returnToOperator(true), 0)
  assert.ok(first.camera.position.z > 1)
})

test('aisles go around the full island and stool without crossing the open front or cabinetry', () => {
  const { camera, view } = fixture()
  const p = camera.position
  stepOnFloor(p, 0, -6)
  assert.ok(p.z >= 0.4)
  stepOnFloor(p, -10, 0)
  assert.ok(p.x < -2.16 && p.x > -3)
  stepOnFloor(p, 0, -10)
  assert.ok(p.z < -2.01 && p.z > -2.9)
  stepOnFloor(p, 4, 0)
  assert.ok(p.x <= -2.16)
  stepOnFloor(p, 0, 0.9)
  stepOnFloor(p, 2, 0)
  stepOnFloor(p, 0, 10)
  assert.ok(p.z <= -1.23)
  view.set(3)
  const t = performance.now()
  for (let i = 0, end = view.travelMs + 10; i <= end; i += 10) {
    view.animate(t + i)
    assert.ok(
      p.x < -1.568 || p.x > 2.032 || p.z < -0.974 || p.z > 0.375 || (p.x > 0.49 && p.z > 0.3),
      p.toArray(),
    )
  }
  samePosition(p, new Vector3(0.543528, view.eyeHeight, 0.36))
})

test('guide walks outside the housing and approaches each bank at the set height', () => {
  const { camera, view } = fixture('lab', 3)
  view.lock(true)
  const bank = (sign) => [
    new Vector3(sign > 0 ? 1.14 : -0.65, 0.35, -0.24),
    new Vector3(sign > 0 ? 0.664 : -0.1996, 0.0078, -0.562),
  ]
  function arrive(eye, target) {
    view.standAt(eye, target)
    assert.equal(view.transitioning, true)
    const now = performance.now()
    let last = camera.position.clone()
    for (let ms = 0, end = view.travelMs + 5; ms <= end; ms += 5) {
      view.animate(now + ms)
      const p = camera.position
      assert.ok(p.x < -0.25 || p.x > 0.72 || p.z > 0.34, p.toArray())
      assert.ok(last.distanceTo(p) < 0.05)
      assert.equal(camera.zoom, 0.64)
      assert.equal(camera.position.y, view.eyeHeight)
      last.copy(p)
      if (!view.transitioning) break
    }
    assert.equal(view.transitioning, false)
    samePosition(camera.position, eye.clone().setY(view.eyeHeight))
    samePosition(view.controls.target, target)
  }
  arrive(...bank(-1))
  arrive(...bank(1))
  arrive(new Vector3(0.23, 0.52, 0.74), new Vector3(0.3, 0.15, -0.4))
})

// Sample position and quaternion independently of the trajectory code.
function measureTravel(view, camera) {
  const duration = view.travelMs
  assert.ok(duration > 0 && Number.isFinite(duration))
  const n = Math.ceil(duration / 5)
  const dt = duration / n
  const before = camera.position.clone()
  const orientation = camera.quaternion.clone()
  let distance = 0,
    top = 0,
    turn = 0,
    first = 0,
    last = 0
  for (let i = 1; i <= n; i++) {
    view.animate(1000 + i * dt)
    const delta = camera.position.distanceTo(before)
    distance += delta
    last = (delta * 1000) / dt
    if (i === 1) first = last
    top = Math.max(top, last)
    turn = Math.max(turn, (((orientation.angleTo(camera.quaternion) * 1000) / dt) * 180) / Math.PI)
    before.copy(camera.position)
    orientation.copy(camera.quaternion)
    assert.ok(Math.abs(view.travelMs - (duration - i * dt)) < 1e-6)
  }
  view.animate(Infinity)
  assert.equal(view.travelMs, 0)
  return { duration, distance, top, turn, first, last }
}

test('walking guides use the selected pace without Shift, easing short and long moves without overshoot', (t) => {
  t.mock.method(performance, 'now', () => 1000)
  const { view, camera } = fixture()
  const pose = (x) => [new Vector3(x, 0.5, 1.1), new Vector3(x, 0.5, 0.1)]
  for (const multiplier of [0.5, 1, 1.5]) {
    view.roaming(157, false, 100, 100 * multiplier)
    for (const metres of [0.035, 1.15, 2.3]) {
      view.standAt(...pose(-0.5), true)
      view.walk('shift', true)
      view.standAt(...pose(-0.5 + metres))
      const { duration, distance, top, first, last } = measureTravel(view, camera)
      const speed = 1.15 * multiplier
      assert.ok(Math.abs(distance - metres) < 1e-7)
      assert.ok(first < top * 0.02 && last < top * 0.02)
      assert.ok(top <= speed + 1e-7)
      if (metres > 1) {
        assert.ok(Math.abs(top - speed) < 1e-7)
        assert.ok(Math.abs(duration - ((metres / speed) * 1000 + 180)) < 1e-6)
      }
    }
  }
})

test('rear-aisle detours budget for the actual path and can exceed 3.6 seconds', (t) => {
  t.mock.method(performance, 'now', () => 1000)
  const { view, camera } = fixture()
  const rear = new Vector3(-0.2, 0.52, -1.8)
  view.standAt(rear, new Vector3(-0.2, 0.52, -2.8), true)
  const screen = new Vector3(0.543528, view.eyeHeight, 0.36)
  const expected = view.distanceTo(screen)
  assert.equal(view.distanceTo(rear.clone().setY(56)), 0)
  assert.equal(view.distanceTo(screen.clone().setY(-999)), expected)
  view.set(3)
  const { duration, distance, top } = measureTravel(view, camera)
  assert.ok(Math.abs(distance - expected) < 0.001)
  samePosition(camera.position, screen)
  assert.ok(duration > 3600)
  assert.ok(distance > 2 * rear.distanceTo(screen))
  assert.ok(Math.abs(duration - ((distance / 1.15) * 1000 + 180)) < 2)
  assert.ok(top <= 1.15 && top > 1.149)
})

test('guide rotation is bounded in combined yaw and pitch and follows the look setting', (t) => {
  t.mock.method(performance, 'now', () => 1000)
  const { view, camera, motion } = fixture()
  const eye = new Vector3(0.2, view.eyeHeight, 1.1)
  for (const multiplier of [0.5, 1, 1.5]) {
    view.roaming(157, false, multiplier * 100, 150)
    view.standAt(eye, new Vector3(0.2, view.eyeHeight, 0.1), true)
    const direction = new Vector3(0, 0, -1).applyEuler(new Euler(-0.63, 1.5, 0, 'YXZ'))
    const to = eye.clone().add(new Vector3(0.08, 0, -0.06))
    view.standAt(to, to.clone().add(direction))
    const { duration, turn, distance } = measureTravel(view, camera)
    const limit = 85 * multiplier
    assert.ok(Math.abs(turn - limit) < 1e-4)
    assert.ok(Math.abs(duration - (((Math.hypot(0.63, 1.5) * 180) / Math.PI / limit) * 1000 + 180)) < 1e-6)
    assert.ok(Math.abs(distance - 0.1) < 1e-7)
    samePosition(camera.getWorldDirection(new Vector3()), direction)
  }
  view.set(0)
  assert.ok(view.travelMs > 0)
  view.walk('d', true)
  assert.equal(view.travelMs, 0)
  motion.matches = true
  view.set(3)
  assert.equal(view.travelMs, 0)
})

test('a change in gaze alone never displaces the eye, even while turning', () => {
  const { camera, view } = fixture()
  const start = camera.position.clone()
  const target = new Vector3(0.38, 0.18, -0.22)
  view.standAt(start, target)
  const now = performance.now()
  for (let ms = 0, end = view.travelMs + 10; ms <= end; ms += 10) {
    view.animate(now + ms)
    samePosition(camera.position, start)
  }
  samePosition(view.controls.target, target)
})

test('pointer lock uses document mouse deltas once. Unlock restores drag.', () => {
  const { camera, view, send } = fixture()
  const gaze = camera.quaternion.clone()
  const eye = camera.position.clone()
  const relative = () =>
    document.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 100, movementY: 0 }))
  relative()
  assert.ok(camera.quaternion.equals(gaze))
  const canvas = view.controls.domElement
  document.pointerLockElement = canvas
  document.dispatchEvent(new Event('pointerlockchange'))
  send('pointerdown', { clientX: 0, clientY: 0 })
  send('pointermove', { clientX: 100, clientY: 0 })
  assert.ok(camera.quaternion.equals(gaze))
  relative()
  assert.ok(Math.abs(camera.quaternion.angleTo(gaze) - 0.2) < 1e-6)
  samePosition(camera.position, eye)
  const turned = camera.quaternion.clone()
  document.pointerLockElement = null
  document.dispatchEvent(new Event('pointerlockchange'))
  relative()
  assert.ok(camera.quaternion.equals(turned))
  send('pointerdown', { clientX: 10, clientY: 20 })
  send('pointermove', { clientX: 100, clientY: 20 })
  assert.ok(!camera.quaternion.equals(turned))
})

function relative(movementX, movementY = 0) {
  document.dispatchEvent(Object.assign(new Event('mousemove'), { movementX, movementY }))
}
function capture(view) {
  document.pointerLockElement = view.controls.domElement
  document.dispatchEvent(new Event('pointerlockchange'))
}

test('captured mouse applies each first delta with equal sensitivity in fullscreen and windowed modes', () => {
  const { camera, view } = fixture()
  capture(view)
  const canvas = view.controls.domElement
  for (const pixels of [400, 800, 1440]) {
    canvas.clientHeight = pixels
    document.dispatchEvent(new Event('fullscreenchange'))
    for (const sensitivity of [50, 100, 150]) {
      view.roaming(157, false, sensitivity)
      const before = camera.quaternion.clone()
      relative(100)
      assert.ok(Math.abs(before.angleTo(camera.quaternion) - 0.002 * sensitivity) < 1e-7)
    }
  }
})

test('screen-sized jumps do not steer or cancel a stance. Ordinary and sustained fast swipes are linear', () => {
  const { camera, view } = fixture()
  capture(view)
  const start = camera.quaternion.clone()
  relative(800)
  relative(-1280)
  relative(5, Number.NaN)
  relative(Infinity)
  assert.equal(view.index, 0)
  assert.ok(camera.quaternion.equals(start))
  relative(1)
  assert.ok(Math.abs(start.angleTo(camera.quaternion) - 0.002) < 1e-7)
  relative(250)
  assert.ok(Math.abs(start.angleTo(camera.quaternion) - 0.002) < 1e-7)
  relative(120)
  relative(220)
  relative(240)
  relative(0, 900)
  relative(-6)
  assert.ok(Math.abs(start.angleTo(camera.quaternion) - 0.002 * (1 + 120 + 220 + 240 - 6)) < 1e-7)
  document.dispatchEvent(new Event('pointerlockchange'))
  relative(-220)
  assert.ok(Math.abs(start.angleTo(camera.quaternion) - 0.002 * 575) < 1e-7)
})

test('drag jumps rebase without a delayed jump. Touch keeps its screen-relative gain', () => {
  const { camera, send } = fixture()
  const start = camera.quaternion.clone()
  const point = (x, pointerType = 'mouse') => ({ pointerType, clientX: x, clientY: 100 })
  send('pointerdown', point(100))
  for (const x of [110, 1250, 1258, Number.NaN, 30, 42]) send('pointermove', point(x))
  send('pointerup')
  assert.ok(Math.abs(start.angleTo(camera.quaternion) - 0.002 * 30) < 1e-7)
  const after = camera.quaternion.clone()
  send('pointerdown', point(10, 'touch'))
  send('pointermove', point(110, 'touch'))
  send('pointerup')
  assert.ok(Math.abs(after.angleTo(camera.quaternion) - 0.3) < 1e-7)
})

test('pitch limits keep the horizon level through repeated horizontal turns', () => {
  const { camera, view } = fixture()
  capture(view)
  const angles = () => new Euler().setFromQuaternion(camera.quaternion, 'YXZ')
  for (const direction of [-1, 1]) {
    for (let i = 0; i < 20; i++) relative(0, direction * 100)
    assert.ok(Math.abs(angles().x + direction * 1.42) < 1e-7)
    for (let i = 0; i < 32; i++) {
      const old = camera.quaternion.clone()
      relative(120)
      assert.ok(Math.abs(old.angleTo(camera.quaternion) - 0.24) < 1e-7)
      assert.ok(Math.abs(angles().z) < 1e-7)
    }
    assert.ok(Math.abs(angles().x + direction * 1.42) < 1e-7)
  }
})

test('UI aim pause retains capture and scripted positioning without releasing the installation lock', () => {
  const { view, camera } = fixture()
  capture(view)
  relative(35)
  view.walk('ShiftLeft', true)
  view.walk('KeyD', true)
  view.animate(performance.now() + 60)
  view.aimEnabled(false)
  const eye = camera.position.clone()
  const before = camera.quaternion.clone()
  relative(70)
  assert.equal(view.walk('w', true), false)
  assert.equal(view.walk('shift', true), false)
  assert.equal(view.animate(Infinity), false)
  samePosition(camera.position, eye)
  assert.ok(camera.quaternion.equals(before))
  assert.equal(document.pointerLockElement, view.controls.domElement)
  view.lock(true)
  const guided = new Vector3(0.45, 0.35, 0.64)
  view.standAt(guided, new Vector3(0.4, 0.3, 0.05))
  view.aimEnabled(true)
  relative(80)
  assert.equal(view.locked, true)
  view.animate(Infinity)
  samePosition(camera.position, guided.clone().setY(view.eyeHeight))
  view.aimEnabled(false)
  view.lock(false)
  const pose = camera.quaternion.clone()
  relative(60)
  assert.ok(camera.quaternion.equals(pose))
  view.aimEnabled(true)
  relative(7)
  assert.ok(Math.abs(pose.angleTo(camera.quaternion) - 0.014) < 1e-7)
  assert.equal(view.animate(Infinity), false)
  samePosition(camera.position, guided.clone().setY(view.eyeHeight))
})

test('Shift changes pace only for held directions, respects both sides and resets on blur', (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const { view, camera } = fixture()
  view.roaming(157, false, 100, 125)
  const step = (multiplier) => {
    const p = camera.position.clone()
    view.animate((now += 40))
    assert.ok(Math.abs(p.distanceTo(camera.position) - 0.04 * 1.15 * 1.25 * multiplier) < 1e-7)
  }
  assert.ok(view.walk('shift', true))
  assert.equal(view.animate(now), false)
  assert.equal(view.index, 0)
  view.walk('KeyD', true)
  step(1.7)
  view.walk('shift', false)
  step(1)
  view.walk('ShiftLeft', true)
  view.walk('ShiftRight', true)
  view.walk('ShiftLeft', false)
  step(1.7)
  view.walk('KeyD', false)
  assert.equal(view.animate(now), false)
  view.walk('KeyW', true)
  step(1.7)
  window.dispatchEvent(new Event('blur'))
  assert.equal(view.animate(now), false)
  view.walk('w', true)
  step(1)
  const start = camera.position.clone()
  now += 15
  view.walk('shift', true)
  now += 25
  view.walk('w', false)
  assert.ok(Math.abs(start.distanceTo(camera.position) - 1.15 * 1.25 * (0.015 + 0.025 * 1.7)) < 1e-7)
})

test('installation lock cancels held keys, relative look, stale drags and manual shortcuts', () => {
  const { camera, view, send } = fixture()
  view.walk('w', true)
  view.animate(performance.now() + 64)
  send('pointerdown', { clientX: 0, clientY: 0 })
  send('pointermove', { clientX: 30, clientY: 0 })
  view.lock(true)
  const p = camera.position.clone(),
    r = camera.quaternion.clone()
  send('pointermove', { clientX: 120, clientY: 0 })
  send('wheel', { deltaY: -50 })
  assert.equal(view.walk('w', true), false)
  document.pointerLockElement = view.controls.domElement
  document.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 80, movementY: -20 }))
  document.pointerLockElement = null
  view.set(0, true)
  assert.equal(view.animate(performance.now() + 1000), false)
  samePosition(camera.position, p)
  assert.ok(camera.quaternion.equals(r))
  const eye = new Vector3(0.24, 0.36, 0.42),
    target = new Vector3(0.31, 0.18, 0.1)
  view.standAt(eye, target)
  view.lock(true)
  view.animate(Infinity)
  samePosition(camera.position, eye.clone().setY(view.eyeHeight))
  view.lock(false)
  send('pointermove', { clientX: 180, clientY: 0 })
  assert.equal(view.animate(performance.now() + 2200), false)
  samePosition(camera.position, eye.clone().setY(view.eyeHeight))
  samePosition(view.controls.target, target)
  assert.equal(view.walk('a', true), true)
})

test('height changes update all viewpoints and bookmarks while preserving authored targets', () => {
  const { camera, view } = fixture()
  const at = (cm) => assert.ok(Math.abs(camera.position.y - (-1.053 + cm / 100)) < 1e-8)
  at(157)
  view.roaming(210, true)
  at(185)
  view.roaming(115, true)
  at(140)
  view.walk('a', true)
  view.animate(performance.now() + 40)
  view.walk('a', false)
  const eye = camera.position.clone(),
    direction = camera.getWorldDirection(new Vector3())
  view.standAt(new Vector3(0.545, 0.345, 0.34), new Vector3(0.54, 0.345, 0.096), true, 3)
  const close = camera.position.clone()
  view.roaming(177, false)
  samePosition(camera.position, close.setY(view.eyeHeight))
  samePosition(view.controls.target, new Vector3(0.54, 0.345, 0.096))
  at(177)
  view.returnToOperator(true)
  at(177)
  samePosition(camera.position, eye.setY(camera.position.y))
  samePosition(camera.getWorldDirection(new Vector3()), direction)
  view.enter('show', -1)
  const gallery = camera.position.clone()
  view.roaming(165, true)
  samePosition(camera.position, gallery)
  view.enter('lab', 0)
  at(165)
  view.lock(true)
  view.standAt(new Vector3(-0.65, 0.35, -0.24), new Vector3(-0.2, 0.01, -0.56), true)
  const guided = camera.position.clone()
  view.roaming(170, false)
  samePosition(camera.position, guided.setY(view.eyeHeight))
  samePosition(view.controls.target, new Vector3(-0.2, 0.01, -0.56))
  at(170)
  view.lock(false)
  view.walk('s', true)
  let prev = camera.position.clone()
  const now = performance.now()
  for (let i = 0; i < 20; i++) {
    view.animate(now + (i + 1) * 50)
    assert.ok(prev.distanceTo(camera.position) < 0.09, 'return horizontally to the aisle')
    at(170)
    prev.copy(camera.position)
  }
  at(170)
  assert.ok(camera.position.z > 0.39)
})

test('all presets, the glass bookmark and return to the deck preserve the selected height and target', () => {
  const { view, camera } = fixture()
  const targets = [
    new Vector3(0.232, 0.26, -0.13),
    new Vector3(0.232, 0.335, -0.04),
    new Vector3(0.232, 0.048, -0.16),
    new Vector3(0.543528, 0.345005, 0.096837),
  ]
  for (const cm of [140, 157, 185]) {
    view.roaming(cm, false)
    assert.equal(view.eyeHeight, cm / 100 - 1.053)
    for (let i = 0; i <= 3; i++) {
      view.set(i)
      const start = performance.now()
      const total = view.travelMs
      for (let elapsed = 0; elapsed <= total + 12; elapsed += 12) {
        view.animate(start + elapsed)
        assert.equal(camera.position.y, view.eyeHeight)
      }
      view.animate(Infinity)
      samePosition(view.controls.target, targets[i])
    }
    view.enter('show', 3)
    const gallery = camera.position.clone()
    view.roaming(160, false)
    samePosition(camera.position, gallery)
    view.enter('lab', 0)
    assert.equal(camera.position.y, view.eyeHeight)
    samePosition(view.controls.target, targets[3])
    assert.equal(view.returnToOperator(true), 2)
    assert.equal(camera.position.y, view.eyeHeight)
    samePosition(view.controls.target, targets[2])
  }
})

test('changing eye height during a locked guide retargets the remaining walk and leaves its target intact', (t) => {
  t.mock.method(performance, 'now', () => 1000)
  const { view, camera } = fixture()
  const eye = new Vector3(-0.65, -4, -0.24),
    target = new Vector3(-0.2, 0.01, -0.56)
  view.lock(true)
  view.standAt(eye, target)
  view.animate(1240)
  const partial = camera.position.clone()
  view.roaming(185, true)
  assert.ok(view.travelMs > 0 && view.locked)
  samePosition(camera.position, partial.setY(view.eyeHeight))
  const total = view.travelMs
  for (let ms = 0; ms <= total + 10; ms += 10) {
    view.animate(1000 + ms)
    assert.equal(camera.position.y, view.eyeHeight)
  }
  samePosition(camera.position, new Vector3(-0.65, view.eyeHeight, -0.24))
  samePosition(view.controls.target, target)
  assert.equal(eye.y, -4)
})

test('observation tools preserve the last physical origin for walking and distance checks', (t) => {
  t.mock.method(performance, 'now', () => 1000)
  for (const tool of [4, 5]) {
    const { view, camera } = fixture()
    const rear = new Vector3(-0.2, 99, -1.8)
    view.standAt(rear, new Vector3(0.3, 0.2, -0.6), true)
    const near = new Vector3(-0.1, -88, -1.8)
    assert.ok(Math.abs(view.distanceTo(near) - 0.1) < 1e-7)
    const eye = new Vector3(0.543528, -1, 0.36)
    const target = new Vector3(0.543528, 0.345005, 0.096837)
    const routed = view.distanceTo(eye)
    assert.ok(routed > 5)
    view.set(tool, true)
    const overhead = camera.position.clone()
    assert.ok(overhead.y > view.eyeHeight)
    view.roaming(183, false)
    samePosition(camera.position, overhead)
    assert.ok(Math.abs(view.distanceTo(eye) - routed) < 1e-7)
    view.standAt(eye, target, false, 3)
    samePosition(camera.position, rear.clone().setY(view.eyeHeight))
    assert.ok(camera.zoom === 0.64)
    const { distance } = measureTravel(view, camera)
    assert.ok(Math.abs(distance - routed) < 0.001)
    samePosition(camera.position, eye.clone().setY(view.eyeHeight))
    samePosition(view.controls.target, target)
    view.returnToOperator(true)
    samePosition(camera.position, rear.clone().setY(view.eyeHeight))
    assert.equal(eye.y, -1)
  }
})

test('bob only affects movement, respects reduced motion and vanishes before bookmarking', () => {
  const { camera, view, motion } = fixture()
  const level = camera.position.y
  view.walk('a', true)
  view.animate(performance.now() + 64)
  assert.ok(Math.abs(camera.position.y - level) > 0.001)
  assert.ok(Math.abs(camera.position.y - level) <= 0.0035)
  view.standAt(new Vector3(0.545, 0.345, 0.34), new Vector3(0.54, 0.345, 0.096), true, 3)
  view.returnToOperator(true)
  assert.ok(Math.abs(camera.position.y - level) < 1e-8)
  for (const [on, reduce] of [
    [false, false],
    [true, true],
  ]) {
    motion.matches = reduce
    view.roaming(157, on)
    view.walk('a', true)
    view.animate(performance.now() + 64)
    assert.ok(Math.abs(camera.position.y - level) < 1e-8)
    view.walk('a', false)
    assert.equal(view.animate(Infinity), false)
  }
})

test('showroom inspection has bounded travel and returns to each product pose without drift', () => {
  const {view,camera} = fixture('show')
  assert.equal(view.productDrag(),undefined)
  view.lock(true)
  const positions = new Set()
  for (const area of ['tools','roof','deck','summary']) {
    view.productPose(area)
    view.animate(Infinity)
    const start = camera.position.clone()
    const target = view.controls.target.clone()
    const distance = start.distanceTo(target)
    positions.add(start.toArray().join())
    for(let n=0;n<6;n++) {
      const drag = view.productDrag()
      drag(n%2?10000:-10000,n%2?-10000:10000)
      assert.ok(camera.position.distanceTo(start)>.01)
      assert.ok(camera.position.z>target.z && camera.position.y>target.y)
      assert.ok(Math.abs(camera.position.distanceTo(target)-distance)<1e-9)
      samePosition(view.controls.target,target)
      view.productPose(area,true)
      assert.ok(view.travelMs<=360)
      assert.equal(view.productDrag(),undefined)
      view.animate(Infinity)
      samePosition(camera.position,start)
      samePosition(view.controls.target,target)
    }
  }
  assert.equal(positions.size,4)
  const lab = fixture('lab')
  lab.view.lock(true)
  assert.equal(lab.view.productDrag(),undefined)
})
