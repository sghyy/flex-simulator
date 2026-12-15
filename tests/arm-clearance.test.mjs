import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { BoxGeometry, Group, Mesh, Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { handRig } from '../src/world/handRig.ts'
import { armClearance } from '../src/world/armClearance.ts'
import { bodyFrame, clearShoulders, restArm, solveArm } from '../src/world/operatorBody.ts'
import { carryPose, gripHand, heldPose, leanToContacts, manualGrip, reachAtBench } from '../src/world/handContact.ts'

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

test('the return arc from a C3 fastener clears the LCD even when the fastener is left of it', () => {
  const env = { open: true, bin: false }
  const solver = armClearance()
  for (let frame = 0; frame <= 72; frame++) {
    const body = wearer(0.36, 0.517, 0.366, -0.3013, env)
    const goals = [-1, 1].map((side) => restArm(body, side, env))
    const u = Math.abs(frame - 36) / 36
    const carried = carryPose(body, new Quaternion(), 0, 0, 0)
    carried.point.z = Math.max(0.18, carried.point.z)
    gripHand({ ...carried, side: 1, weight: 1, curl: 1 }, goals[1])
    const point = new Vector3(0.3155, 0.134 + 0.067 * u, -0.15)
    gripHand(manualGrip(body, 1, point, new Vector3(0, 1, 0), 'driver', 0, 1 - u), goals[1])
    leanToContacts(body, goals)
    const { report } = step(solver, body, goals, env, frame)
    assert.ok(report.arms[1].depthMm < 1, JSON.stringify({ frame, arm: report.arms[1] }))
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

test('the pinch can reach the dock and the narrow nozzle while staying clear of the front post', () => {
  const fixture = new Group(), instrument = new Group(), housing = new Group()
  // Reproduce the lower housing and tube as two distinct collision regions.
  const caseMesh = new Mesh(new BoxGeometry(0.049, 0.293, 0.064))
  const tube = new Mesh(new BoxGeometry(0.005, 0.132, 0.005))
  caseMesh.position.set(-0.0135, -0.0315, 0.032)
  tube.position.set(-0.008, -0.193, 0.022)
  tube.name = 'nozzle'
  housing.add(caseMesh, tube)
  instrument.add(housing)
  instrument.position.set(0, 0.50915, -0.11)
  fixture.add(instrument)
  fixture.updateMatrixWorld()
  const env = { open: true, bin: false, mounted: new Map([['pipette', instrument]]) }
  const solver = armClearance()
  for (let frame = 0; frame <= 64; frame++) {
    const atDock = frame < 12
    const point = atDock ? new Vector3(0.603, 0.15, 0.0643) : new Vector3(-0.008, 0.2355, -0.088)
    const body = atDock
      ? wearer(0.52, 0.517, 0.455, -0.13, env)
      : wearer(-0.083, 0.517, 0.366, -0.15, env)
    if (frame === 12) solver.clear()
    const goals = [-1, 1].map((side) => restArm(body, side, env))
    const twist = -0.565 * Math.max(0, (frame - 12) / 52)
    gripHand(manualGrip(body, 1, point, new Vector3(0, 1, 0), 'pinch', twist, 1), goals[1])
    leanToContacts(body, goals)
    const { report } = step(solver, body, goals, env, frame)
    const arm = report.arms[1]
    assert.ok(arm.driftMm < 0.1 && arm.depthMm < 1, JSON.stringify(arm))
  }
})
