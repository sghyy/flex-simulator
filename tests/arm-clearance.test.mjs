import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { BoxGeometry, Group, Mesh, Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { handRig } from '../src/world/handRig.ts'
import { armClearance } from '../src/world/armClearance.ts'
import { bodyFrame, clearShoulders, restArm, solveArm } from '../src/world/operatorBody.ts'
import { gripHand, heldPose, leanToContacts, manualGrip, reachAtBench } from '../src/world/handContact.ts'

const hands = await Promise.all(['left', 'right'].map(async (side) => {
  const bytes = await readFile(new URL('../src/world/hands/' + side + '.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  return handRig(scene, side)
}))
function wearer(x, y, z, yaw, env) {
  const frame = bodyFrame(new Vector3(x, y, z), new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), yaw, y)
  clearShoulders(frame, env)
  return frame
}
function step(solver, body, goals, env, frame) {
  for (const [i, { pointing, grip, pinch, style }] of goals.entries())
    hands[i].pose(pointing, grip, pinch, style === 'bar' || style === 'driver')
  const result = solver.sample(body, goals, hands, env, frame * 1000 / 60, false)
  for (const arm of result.arms) {
    assert.ok(Math.abs(arm.elbow.distanceTo(arm.wrist) - 0.26 * body.scale) < 1e-7)
    assert.ok(Math.abs(arm.elbow.distanceTo(arm.shoulder) - 0.30 * body.scale) < 1e-7)
  }
  return result
}

test('a full walking turn clears the folded sash, front posts, worktop and bin at three eye heights', () => {
  const machineRoot = new Group()
  const panel = new Mesh(new BoxGeometry(0.778, 0.003, 0.207))
  panel.position.set(0.232, 0.603, 0.194)
  panel.rotation.x = -0.105
  panel.name = 'FRONT_DOOR_CLEAR_PC_UPPER'
  machineRoot.add(panel)
  machineRoot.updateMatrixWorld()
  const env = { open: true, bin: true, machineRoot }
  for (const y of [0.347, 0.517, 0.797]) {
    const solver = armClearance()
    hands.forEach((h) => assert.equal(h.fingers.length, 20))
    for (let frame = 0; frame <= 256; frame++) {
      const t = frame / 256
      const body = wearer(-0.5 + 1.48 * t, y, 0.4, Math.PI * 2 * t, env)
      body.swing = 1.26 * Math.cos(12 * Math.PI * t)
      const goals = [-1, 1].map((side) => restArm(body, side, env))
      const { report } = step(solver, body, goals, env, frame)
      assert.equal(body.eye.y, y)
      for (const a of report.arms)
        assert.ok(a.depthMm < 1, JSON.stringify({ frame, y, a }))
    }
  }
})

test('a tool reaches the mat without driving the folded fingertips through the top', () => {
  const solver = armClearance()
  const env = { open: true, bin: false }
  const station = new Vector3(-0.521, -0.137, -0.019)
  for (let frame = 0; frame <= 40; frame++) {
    const body = wearer(-0.658, 0.348, 0.397, -0.22, env)
    body.chest.addScaledVector(body.forward, 0.128)
    const goals = [-1, 1].map((side) => restArm(body, side, env))
    const point = station.clone()
    point.y += 0.22 * (1 - frame / 40)
    const target = goals[1]
    gripHand({ style: 'pad', point, side: 1, curl: 1, weight: 1, rotation: new Quaternion() }, target)
    reachAtBench(body, target)
    const { arms, report } = step(solver, body, goals, env, frame)
    const pose = heldPose(arms[1].wrist, target.rotation, target.padLift)
    const handle = new Vector3(0, 0.133, 0).applyQuaternion(pose.rotation).add(pose.point)
    assert.ok(handle.distanceTo(point) < 1e-7)
    assert.ok(report.arms[1].depthMm < 1, JSON.stringify(report.arms[1]))
  }
})

test('both hands remain planted through a lift, release without wrist flips and stop repainting', () => {
  const env = { open: true, bin: false }
  const solver = armClearance()
  for (let frame = 0; frame <= 100; frame++) {
    const body = wearer(0.152, 0.517, 0.325, 0.19, env)
    const goals = [-1, 1].map((side) => {
      const hand = restArm(body, side, env)
      if (frame < 60) {
        const point = new Vector3(0.02175 + side * 0.11175, 0.029 + frame * 0.002, -0.15)
        gripHand(manualGrip(body, side, point, new Vector3(0, 0, 1), 'bar', 0, 1), hand)
      }
      return hand
    })
    leanToContacts(body, goals)
    const { report, moving } = step(solver, body, goals, env, frame)
    for (const a of report.arms) {
      assert.ok(a.turnDeg < 11, JSON.stringify(a))
      if (frame < 60) {
        assert.ok(a.driftMm < 0.1, JSON.stringify(a))
        assert.ok(a.depthMm < 1, JSON.stringify(a))
      }
    }
    if (frame === 100) assert.equal(moving, false)
  }
})

test('an installed neighbour can deflect a sleeve without changing reach, then move away', () => {
  const assembly = new Group(), base = new Group()
  const neighbour = new Mesh(new BoxGeometry(0.03, 0.03, 0.03))
  neighbour.name = 'test-column'
  assembly.add(base)
  base.add(neighbour)
  const env = { open: true, bin: false, mounted: new Map([['column', base]]) }
  const body = wearer(0.15, 0.517, 0.63, 0, env)
  function targets() {
    const pair = [-1, 1].map((side) => restArm(body, side, env))
    pair[1].wrist.set(0.29, 0.25, 0.34)
    pair[1].phase = 'contact'
    return pair
  }
  const neutral = solveArm(body, targets()[1])
  neighbour.position.copy(neutral.elbow)
  assembly.updateMatrixWorld()
  const solver = armClearance()
  const { arms, report } = step(solver, body, targets(), env, 1)
  assert.ok(arms[1].wrist.distanceTo(neutral.wrist) < 1e-7)
  assert.ok(arms[1].elbow.distanceTo(neutral.elbow) > 0.07)
  assert.ok(report.arms[1].depthMm < 1)
  neighbour.position.z -= 2
  assembly.updateMatrixWorld()
  for (let frame = 2; frame <= 30; frame++) {
    const pose = step(solver, body, targets(), env, frame)
    if (frame === 30) {
      assert.equal(pose.moving, false)
      assert.ok(pose.arms[1].elbow.distanceTo(neutral.elbow) < 1e-7)
    }
  }
})
