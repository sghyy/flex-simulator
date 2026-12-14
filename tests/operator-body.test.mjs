import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { stepOnFloor } from '../src/world/operator.ts'
import {
  bodyFrame,
  clearRaised,
  operatorMotion,
  restArm,
  shoulderAt,
  solveArm,
  wristInRange,
} from '../src/world/operatorBody.ts'
import { screenReach } from '../src/world/screenReach.ts'
import { touchStance } from '../src/world/touchStance.ts'
import { workPosition } from '../src/world/workPositions.ts'

const heights = [1.4, 1.57, 1.85].map((h) => h - 1.053)
const forward = new Vector3(0, 0, -1)
const empty = { open: false, bin: false }
const full = { open: true, bin: true }
const close = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, `${a} should be near ${b}`)
const heading = (angle) => new Vector3(-Math.sin(angle), 0, -Math.cos(angle))
const frame = (eye, gaze) => bodyFrame(eye, gaze, Math.atan2(-gaze.x, -gaze.z), eye.y)

test('the head can look around without a step, shoulders then follow along the short arc and settle', () => {
  const motion = operatorMotion()
  const eye = new Vector3(0, 0.517, 1)
  let now = 0
  const look = (angle) => motion.sample(eye, heading(angle), 0.517, (now += 16), true, false, false)
  const still = look(0)
  eye.y += 0.003
  close(look(0.12).chest.distanceTo(still.chest), 0)
  assert.equal(motion.moving, false)
  let body = look(0.9)
  assert.ok(body.yaw > 0 && body.yaw < 0.8 && motion.moving)
  for (let i = 0; i < 60; i++) {
    const next = look(0.9)
    assert.ok(next.yaw >= body.yaw - 1e-8 && next.yaw < 0.9)
    body = next
  }
  assert.ok(body.yaw > 0.65)
  assert.equal(body.distance, 0)
  assert.equal(body.swing, 0)
  assert.equal(motion.moving, false)
  motion.reset()
  assert.equal(motion.pose, undefined)
  const before = look(Math.PI - 0.04)
  const after = look(-Math.PI + 0.04)
  close(before.forward.angleTo(after.forward), 0)
  assert.equal(motion.moving, false)
})

test('swing follows horizontal displacement at any sample rate, alternating arms and increasing with Shift', () => {
  function stride(fast, steps) {
    const motion = operatorMotion()
    const speed = fast ? 1.15 * 1.7 : 1.15
    const poses = []
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const eye = new Vector3(-1 + speed * t, 0.517 + 0.003 * Math.sin(19 * t), 1)
      poses.push(motion.sample(eye, forward, 0.517, 1000 * t, true, fast, false))
    }
    close(motion.pose.distance, speed)
    return poses
  }
  const slow = stride(false, 30)
  const fine = stride(false, 120)
  slow.forEach((p, i) => close(p.swing, fine[i * 4].swing))
  const fast = stride(true, 30)
  const peak = (poses) => Math.max(...poses.map((pose) => pose.swing))
  assert.ok(peak(slow) > 0.95 && peak(fast) > peak(slow) * 1.2)
  assert.ok(fast.findIndex((p) => p.swing < 0) < slow.findIndex((p) => p.swing < 0))
  const leftZ = (p) => restArm(p, -1, empty).wrist.z
  const rightZ = (p) => restArm(p, 1, empty).wrist.z
  const home = leftZ(slow[0])
  for (const i of [8, 24]) {
    const p = slow[i]
    close(leftZ(p) + rightZ(p), 2 * home)
    assert.ok(i === 8 ? leftZ(p) - rightZ(p) > 0.18 : rightZ(p) - leftZ(p) > 0.18)
  }
})

test('pressing into the bench stops the stride and a jump, disabled swing or reduced motion clears it', () => {
  const motion = operatorMotion()
  const eye = new Vector3(0, 0.517, 0.7)
  let now = 0
  const move = (dx, dz, swing = true, reduce = false) => {
    stepOnFloor(eye, dx, dz)
    return motion.sample(eye, forward, 0.517, (now += 40), swing, false, reduce)
  }
  move(0, 0)
  for (let i = 0; i < 6; i++) move(0, -0.05)
  assert.ok(motion.pose.swing > 0.9 && motion.moving)
  let previous = motion.pose.swing
  for (let i = 0; i < 10; i++) {
    const body = move(0, -0.05)
    close(body.distance, 0.3)
    assert.ok(body.swing <= previous && body.swing >= 0)
    if (i === 0) assert.ok(body.swing > 0, 'the arms should ease to a stop')
    previous = body.swing
  }
  assert.equal(motion.pose.swing, 0)
  assert.equal(motion.moving, false)
  assert.ok(move(0.1, 0).swing > 0)
  assert.equal(move(0.1, 0, false).swing, 0)
  assert.equal(motion.moving, false)
  assert.ok(move(0.1, 0).swing > 0)
  assert.equal(move(0.1, 0, true, true).swing, 0)
  assert.equal(motion.moving, false)
  assert.ok(move(0.1, 0).swing > 0)
  const jumped = move(0.6, 0)
  close(jumped.distance, 0.8)
  assert.equal(jumped.swing, 0)
  assert.equal(motion.moving, false)
})

test('both IK chains preserve bone lengths for exact, folded, singular and unreachable targets', () => {
  for (const y of heights) {
    const body = frame(new Vector3(0.2, y, 1), heading(1.7))
    const k = body.scale
    close(body.eyeHeight, y + 1.053)
    close(shoulderAt(body, -1).distanceTo(shoulderAt(body, 1)), 0.36 * k)
    for (const side of [-1, 1]) {
      const origin = shoulderAt(body, side)
      for (const axis of [body.forward, body.right, new Vector3(0, -1, 0), new Vector3(0, 1, 0)]) {
        for (const d of [0, 0.025, 0.07, 0.35, 0.55, 1]) {
          const wrist = origin.clone().addScaledVector(axis, k * d)
          const original = wrist.clone()
          const arm = solveArm(body, {
            wrist,
            side,
            rotation: new Quaternion(),
            phase: 'reach',
            pointing: 1,
          })
          close(arm.shoulder.distanceTo(origin), 0)
          close(arm.elbow.distanceTo(origin), 0.3 * k)
          close(arm.elbow.distanceTo(arm.wrist), 0.26 * k)
          assert.ok(wrist.equals(original))
          const inside = d > 0.04 && d < 0.56
          assert.equal(arm.reachable, inside)
          if (side === 1) assert.equal(wristInRange(body, wrist), inside)
          if (inside) close(arm.wrist.distanceTo(wrist), 0)
          else close(origin.distanceTo(arm.wrist), (d < 0.04 ? 0.04 : 0.56) * k, 0.0002)
        }
      }
    }
  }
})

test('the wrists tuck over the bench at both USB stations and lift above the fitted external bin', () => {
  // Floor at -1.053, bench at -0.153, top of the 663.5 mm bin at -0.3895.
  for (const y of heights) {
    for (const station of ['usbLeft', 'usbRight']) {
      const { eye, target } = workPosition(station, 1.6, y)
      const body = frame(eye, target.sub(eye).normalize())
      for (const side of [-1, 1]) {
        const arm = solveArm(body, restArm(body, side, full))
        assert.ok(arm.reachable)
        const tip = new Vector3(0, 0, -0.181).applyQuaternion(arm.rotation).add(arm.wrist)
        assert.ok(tip.y > -0.153 && arm.elbow.y - 0.064 * body.scale > -0.153)
        assert.ok(station === 'usbLeft' ? tip.x < -0.28 : tip.x > 0.74)
      }
    }
  }
  const body = frame(new Vector3(0.17, heights[0], 0.4), forward)
  const low = restArm(body, 1, empty)
  const raised = solveArm(body, restArm(body, 1, { open: false, bin: true }))
  assert.ok(raised.reachable && raised.wrist.y - low.wrist.y > 0.1)
  assert.ok(raised.wrist.y - 0.181 > -0.3895)
  assert.ok(restArm(body, -1, full).wrist.equals(restArm(body, -1, empty).wrist))
})

test('hand inspection clears the cabinet, raised front window, worktop and optional bin only in their zones', () => {
  const lift = (x, y, z, env) => {
    const wrist = new Vector3(x, y, z)
    clearRaised(wrist, env)
    return wrist
  }
  const closed = lift(0.2, 0.45, 0.1, empty)
  const opened = lift(0.2, 0.45, 0.1, full)
  assert.ok(closed.z > 0.2 && closed.z < 0.3)
  assert.ok(opened.z > 0.299 + 0.13)
  assert.ok(lift(0.9, -0.3, -0.4, empty).y > -0.153 + 0.09)
  assert.ok(lift(0.4, -0.4, 0.3, full).y > -0.3895 + 0.14)
  assert.equal(lift(0.4, -0.4, 0.3, empty).y, -0.4)
  assert.ok(lift(0.9, 0.4, 0.18, full).equals(new Vector3(0.9, 0.4, 0.18)))
})

// A free-standing 160 × 100 mm test panel. The virtual glove's wrist sits
// behind and to the right of contact, independent of skin vertex order.
const panel = (x, y) => new Vector3(0.544 + (x / 1024 - 0.5) * 0.16, 0.345 + (0.5 - y / 600) * 0.1, 0.097)
const centre = panel(512, 300)
const corners = [
  [0, 0],
  [0, 600],
  [1024, 0],
  [1024, 600],
]
const hit = { x: 512, y: 300 }
function canReach(eye, gaze, point) {
  const body = frame(eye, gaze)
  const targets = point ? [[point.x, point.y]] : corners
  return targets.every(([x, y]) =>
    wristInRange(body, panel(x, y).add(new Vector3(0.108, -0.082, 0.118)), 0.009),
  )
}
function display(width, height, y, z) {
  const camera = new PerspectiveCamera(32, width / height, 0.007, 18)
  camera.zoom = 0.64 * Math.min(1, camera.aspect / 0.94)
  camera.updateProjectionMatrix()
  camera.position.set(centre.x, y, z)
  camera.lookAt(centre)
  const read = () => screenReach(camera, width, height, panel, y)
  const plan = (check = canReach, point = hit) =>
    touchStance(camera, width, height, panel, y, read(), check, point)
  return { camera, read, plan }
}

test('an initial reading approach keeps the lens and eye height, reaching the entire panel on arrival', () => {
  for (const [w, h] of [
    [1280, 800],
    [3840, 2160],
    [390, 844],
    [844, 390],
  ]) {
    for (const y of heights) {
      const { camera, read, plan } = display(w, h, y, 1.32)
      const before = camera.clone()
      assert.equal(read().readable, false)
      const next = plan()
      assert.ok(next?.eye && next.target.equals(centre))
      assert.ok(camera.position.equals(before.position) && camera.quaternion.equals(before.quaternion))
      close(next.eye.y, y)
      assert.ok(next.eye.z >= 0.3199 && next.eye.z < camera.position.z)
      camera.position.copy(next.eye)
      camera.lookAt(next.target)
      assert.ok(read().readable && camera.projectionMatrix.equals(before.projectionMatrix))
      assert.ok(canReach(next.eye, camera.getWorldDirection(new Vector3())))
      for (const [x, y] of corners) assert.equal(plan(canReach, { x, y }), 'here')
    }
  }
})

test('a legible 4K panel requires only the first reachable step, and an obstruction rejects all stances', () => {
  for (const y of heights) {
    const { camera, read, plan } = display(3840, 2160, y, 0.88)
    assert.ok(read().readable)
    const from = camera.position.clone()
    assert.equal(canReach(from, camera.getWorldDirection(new Vector3()), hit), false)
    assert.equal(
      plan(() => false),
      undefined,
    )
    const next = plan()
    assert.ok(next?.eye)
    close(next.eye.y, y)
    const almost = next.eye.clone().addScaledVector(from.clone().sub(next.eye).normalize(), 0.001)
    assert.equal(canReach(almost, centre.clone().sub(almost).normalize(), hit), false, 'walked past reach')
    camera.position.copy(next.eye)
    camera.lookAt(next.target)
    assert.ok(read().readable)
    assert.equal(plan(), 'here')
    assert.equal(
      canReach(next.eye, camera.getWorldDirection(new Vector3())),
      false,
      'unneeded all-corner move',
    )
  }
})

test('a known depth limit gives a sub-millimetre bound on the first usable stance', () => {
  const { plan } = display(3840, 2160, heights[1], 0.82)
  const next = plan((eye, gaze, point) => {
    assert.equal(point, hit)
    close(gaze.length(), 1)
    return eye.z <= 0.601
  })
  assert.ok(next.eye.z <= 0.601 && next.eye.z > 0.6005)
  close(next.eye.x, centre.x)
})
