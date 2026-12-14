import assert from 'node:assert/strict'
import { test } from 'node:test'
import { leanToContacts } from '../src/world/handContact.ts'
import { Quaternion, Vector3 } from 'three'
import { operatorRoute, stepOnFloor } from '../src/world/operator.ts'
import { bodyFrame, solveArm } from '../src/world/operatorBody.ts'
import { carryPose, gripHand, heldPose, postureDrop, reachAtBench } from '../src/world/handContact.ts'

function target() {
  return { side: 1, pointing: 0, rotation: new Quaternion(), wrist: new Vector3(), phase: 'rest' }
}
const eq = (n, m) => assert.ok(Math.abs(n - m) < 0.000001, n + ' vs ' + m)

test('grip closure preserves the driver pivot through arbitrary inspection angles', () => {
  const eye = new Vector3(0, 0.517, 1)
  const body = bodyFrame(eye, new Vector3(0, 0, -1), 0, eye.y)
  for (const lift of [0, 0.5, 1]) {
    for (const roll of [-0.94, 0, 0.94]) {
      for (const tilt of [-0.58, 0, 0.52]) {
        const grip = carryPose(body, new Quaternion(), lift, roll, tilt)
        const hand = target()
        gripHand({ ...grip, side: 1, weight: 1, curl: 1 }, hand)
        const solved = solveArm(body, hand)
        assert.ok(solved.reachable)
        const pose = heldPose(solved.wrist, hand.rotation)
        const contact = new Vector3(0, 0.133, 0).applyQuaternion(pose.rotation).add(pose.point)
        eq(contact.distanceTo(grip.point), 0)
        eq(pose.point.distanceTo(contact), 0.133)
      }
    }
  }
})

for (const height of [140, 157, 185])
  test('handle, tray and pad actually meet a fixed-length arm at ' + height + ' cm', () => {
    const y = height / 100 - 1.053
    for (const [station, x, h, z, standing] of [
      ['handle', -1.2405, -0.276, 0.107, 0.483],
      ['handle', -1.2405, -0.276, 0.427, 0.803],
      ['tray', -1.1965, -0.294, 0.286, 0.68],
      ['pad', -0.521, -0.137, -0.019, 0.397],
    ]) {
      const grip = new Vector3(x, h, z)
      const eye = new Vector3(x - 0.137, y, standing)
      const drop = postureDrop(y, station)
      eye.y -= drop
      const gaze = grip.clone().sub(eye).normalize()
      const body = bodyFrame(eye, gaze, Math.atan2(-gaze.x, -gaze.z), y)
      body.chest.y -= drop
      body.chest.addScaledVector(body.forward, 0.128 * Math.min(1, drop / 0.15))
      const hand = target()
      gripHand({ side: 1, point: grip, rotation: new Quaternion(), weight: 1, curl: 1 }, hand)
      reachAtBench(body, hand)
      const arm = solveArm(body, hand)
      eq(arm.wrist.distanceTo(hand.wrist), 0)
      eq(arm.wrist.distanceTo(arm.elbow), body.scale * 0.26)
      eq(arm.elbow.distanceTo(arm.shoulder), body.scale * 0.3)
    }
  })

test('free movement and assisted approaches clear the open drawer on the aisle side', () => {
  const drawer = { left: -1.561, right: -0.92, front: 0.435, back: 0.066 }
  const eye = new Vector3(-1.28, 0.517, 1.3)
  stepOnFloor(eye, 0, -1.2, drawer)
  eq(eye.z, 0.665)
  const a = new Vector3(-2, 0.517, 0.45),
    b = new Vector3(-0.52, 0.517, 0.53)
  const way = operatorRoute(a, b, drawer)
  for (let i = 1; i < way.length; i++)
    for (let k = 0; k < 100; k++) {
      const p = way[i - 1].clone().lerp(way[i], k / 100)
      assert.ok(p.x <= drawer.left - 0.19 || p.x >= drawer.right + 0.19 || p.z >= drawer.front + 0.23)
      eq(p.y, 0.517)
    }
  assert.deepEqual(operatorRoute(a, b), [a, b])
})

test('a shared lean reaches two staggered grips, within the torso limit', () => {
  const body = bodyFrame(new Vector3(0, 0.517, 1), new Vector3(0, 0, -1), 0, 0.517)
  const original = body.chest.clone()
  const pair = [-1, 1].map((side) => ({
    ...target(),
    side,
    phase: 'grasp',
    wrist: original.clone().add(new Vector3(side * 0.18, 0, side === 1 ? -0.6 : -0.68)),
  }))
  leanToContacts(body, pair)
  for (const hand of pair) eq(hand.wrist.distanceTo(solveArm(body, hand).wrist), 0)
  body.chest.copy(original)
  pair[0].wrist.z -= 2
  leanToContacts(body, pair)
  eq(body.chest.distanceTo(original), 0.26)
  assert.equal(solveArm(body, pair[0]).reachable, false)
})
