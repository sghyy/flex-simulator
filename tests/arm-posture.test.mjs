import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Group, MathUtils, MeshBasicMaterial, Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { doorPoses } from '../src/flex/visual/door.ts'
import { armClearance } from '../src/world/armClearance.ts'
import { jointAngles } from '../src/world/armPosture.ts'
import { carryPose, gripHand, leanToContacts, manualGrip } from '../src/world/handContact.ts'
import { handRig } from '../src/world/handRig.ts'
import { bodyFrame, clearShoulders, restArm, shoulderAt, solveArm } from '../src/world/operatorBody.ts'
import { operatorCoat } from '../src/world/operatorCoat.ts'

const heights = [0.347, 0.517, 0.797]
const env = { open: true, bin: false }
const gloves = await Promise.all(['left', 'right'].map(async (side) => {
  const bytes = await readFile(new URL('../src/world/hands/' + side + '.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  return handRig(scene, side)
}))
function operator(x, y, z, yaw) {
  const gaze = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
  const body = bodyFrame(new Vector3(x, y, z), gaze, yaw, y)
  clearShoulders(body, env)
  return body
}
function step(solver, body, goals, frame, environment = env) {
  const originalEye = body.eye.clone()
  leanToContacts(body, goals)
  for (const [i, g] of goals.entries())
    gloves[i].pose(g.pointing, g.grip, g.pinch, g.style === 'driver' || g.style === 'bar', g)
  const result = solver.sample(body, goals, gloves, environment, frame * 1000 / 60, false)
  assert.deepEqual(body.eye, originalEye)
  for (const m of result.report.arms) {
    assert.ok(m.lengthErrorMm < 1e-5)
    assert.ok(m.turnRateDeg < 603, JSON.stringify(m))
    if (m.weight === 1) assert.ok(m.driftMm < 0.1, JSON.stringify(m))
  }
  return result
}

test('a lateral reach sweeps through the shoulder axis without flipping the elbow', () => {
  const body = operator(0.25, 0.517, 1, 0.25)
  for (const side of [-1, 1]) {
    const shoulder = shoulderAt(body, side)
    const goal = restArm(body, side, env)
    let last
    for (let i = -50; i <= 50; i++) {
      goal.wrist.copy(shoulder).addScaledVector(body.right, side * 0.41).addScaledVector(body.forward, i * 0.001)
      const arm = solveArm(body, goal)
      if (last) assert.ok(last.distanceTo(arm.elbow) < 0.002)
      assert.ok(arm.elbow.y < shoulder.y - 0.10)
      last = arm.elbow
    }
  }
})

test('wrist diagnostics separate forearm twist, side deviation and flexion', () => {
  const arm = {
    shoulder: new Vector3(0, 0.3, 0.26), elbow: new Vector3(0, 0, 0.26),
    wrist: new Vector3(), rotation: new Quaternion(),
  }
  for (const [axis, bend, side] of [[new Vector3(0, 0, 1), 0, 0],
    [new Vector3(1, 0, 0), 30, 0], [new Vector3(0, 1, 0), 30, 30]]) {
    arm.rotation.setFromAxisAngle(axis, Math.PI / 6)
    const m = jointAngles(arm, 1)
    assert.ok(Math.abs(m.sideDeg - side) < 1e-6 && Math.abs(m.wristDeg - bend) < 1e-6)
    assert.equal(m.elbowDeg, 90)
    assert.equal(m.lengthErrorMm, 0)
  }
})

test('a loaded lift draws in both elbows and clears the lip on release at all heights', () => {
  for (const y of heights) {
    const solver = armClearance()
    let last
    for (let i = 0; i < 116; i++) {
      const body = operator(0.152, y, 0.325, 0.19)
      body.load = i < 80 ? 0.9 : 0
      const goals = [-1, 1].map((side) => {
        const h = restArm(body, side, env)
        if (i < 80) {
          const grip = new Vector3(0.02175 + side * 0.11175, 0.029 + i * 0.002, -0.15)
          gripHand(manualGrip(body, side, grip, new Vector3(0, 0, 1), 'bar', 0, 1), h)
          h.contactPhase = 'contact'
        }
        return h
      })
      last = step(solver, body, goals, i)
      for (const m of last.report.arms) {
        if (i < 80) {
          assert.equal(m.contactPhase, 'contact')
          assert.ok(m.wristDeg < 40 && m.sideDeg < 30 && m.elbowDeg > 8, JSON.stringify(m))
        }
        assert.ok(m.depthMm < 3, JSON.stringify(m))
      }
    }
    assert.equal(last.moving, false)
  }
})

test('the tool clears the display on the way in and out and turns continuously back into the carry grip', () => {
  for (const y of heights) {
    const solver = armClearance()
    for (let i = 0; i < 110; i++) {
      const body = operator(0.17, y, 0.35, -0.506)
      const goals = [-1, 1].map((side) => restArm(body, side, env))
      const carry = carryPose(body, new Quaternion(), 0, 0, 0)
      carry.point.z = Math.max(0.18, carry.point.z)
      gripHand({ ...carry, side: 1, weight: 1, curl: 1 }, goals[1])
      goals[1].phase = 'carry'
      const weight = MathUtils.smoothstep(i, 0, 44) * (1 - MathUtils.smoothstep(i, 48, 93))
      const point = new Vector3(0.4863, 0.189, -0.1125)
      gripHand(manualGrip(body, 1, point, new Vector3(0, 1, 0), 'driver', 0, weight), goals[1])
      const result = step(solver, body, goals, i)
      const arm = result.report.arms[1]
      assert.ok(arm.depthMm < 1 && arm.sideDeg < 35 && arm.wristDeg < 60, JSON.stringify(arm))
      if (i === 109) assert.equal(result.moving, false)
    }
  }
})

test('a stalled frame cannot spend a whole turn in one image or detach the grasp', () => {
  const solver = armClearance()
  for (const [frame, twist] of [[1, -0.6], [26, 0.6], [40, -0.6]]) {
    const body = operator(0.23, 0.517, 0.45, 0)
    const goals = [-1, 1].map(side => restArm(body, side, env))
    gripHand(manualGrip(body, 1, new Vector3(0.34, 0.16, 0.06),
      new Vector3(0, 1, 0), 'driver', twist, 1), goals[1])
    const result = step(solver, body, goals, frame)
    const current = result.report.arms[1]
    if (frame > 1) assert.ok(current.turnDeg > 0.1 && current.turnDeg < 25.1)
  }
})

test('a short operator keeps the bracing sleeve above the lip during both C1 driver strokes', () => {
  const solver = armClearance()
  const up = new Vector3(0, 1, 0)
  for (let i = 0; i < 110; i++) {
    const body = operator(0.182, 0.347, 0.325, 0.023)
    const left = restArm(body, -1, env), right = restArm(body, 1, env)
    const brace = new Vector3(-0.059, 0.025, -0.09)
    const driver = new Vector3(i < 54 ? -0.005 : -0.097, i < 54 ? 0.197 : 0.134, -0.15)
    gripHand(manualGrip(body, -1, brace, up, 'support', 0.28, 1), left)
    gripHand(manualGrip(body, 1, driver, up, 'driver', 0.8 * Math.sin(i / 3), 1), right)
    const { arms, report } = step(solver, body, [left, right], i)
    const m = report.arms[0]
    assert.ok(m.depthMm < 1 && m.sideDeg < 35 && m.wristDeg < 60, JSON.stringify(m))
    if (i >= 60) {
      const sleeve = arms[0].wrist.clone().lerp(arms[0].elbow, 1 / 6)
      const working = arms[1].wrist.clone().lerp(arms[1].elbow, 1 / 2)
      assert.ok(sleeve.distanceTo(working) > 0.08)
    }
  }
})

test('cross-body A1 and B1 fastening clears the raised window and rail with both palms planted', async () => {
  const bytes = await readFile(new URL('../public/models/local/device.glb', import.meta.url))
  // Use the actual hinged panels. This geometry-only test does not need
  // image decoding or a WebGL context.
  const loader = new GLTFLoader().register(() => ({
    name: 'geometry-only', loadMaterial: () => Promise.resolve(new MeshBasicMaterial()),
  }))
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
  doorPoses(scene)(true)
  const setup = { ...env, machineRoot: scene }
  const up = new Vector3(0, 1, 0)
  for (const y of heights) {
    for (const depth of [0.257, 0.364]) {
      const solver = armClearance()
      const eye = new Vector3(0.182, y, 0.325)
      const gaze = new Vector3(0.14, 0.01, -depth).sub(eye).normalize()
      const yaw = depth > 0.3 ? -0.003 : 0.008
      for (let i = 0; i <= 90; i++) {
        const body = bodyFrame(eye, gaze, yaw, y)
        clearShoulders(body, setup)
        const left = restArm(body, -1, setup), right = restArm(body, 1, setup)
        const brace = new Vector3(-0.059, 0.037, 0.081 - depth)
        const across = MathUtils.smoothstep(i, 30, 47)
        const driver = new Vector3(0.14 - 0.237 * across, 0.134 + 0.063 * Math.cos(i * 0.14) ** 2, -depth)
        gripHand(manualGrip(body, -1, brace, up, 'support', 0.28, 1), left)
        gripHand(manualGrip(body, 1, driver, up, 'driver', 0.61 * Math.sin(i / 3), 1), right)
        const { report } = step(solver, body, [left, right], i, setup)
        assert.equal(body.yaw, yaw)
        assert.deepEqual(body.gaze, gaze)
        for (const m of report.arms)
          assert.ok(m.depthMm < 1 && m.wristDeg < 60, JSON.stringify({ i, depth, y, m }))
      }
      // Include the unplanted transitions. A short wearer has to clear
      // the fascia before lowering either hand after releasing the bars.
      for (const release of [true, false]) {
        const pass = armClearance()
        for (let i = 0; i <= 18; i++) {
          const body = bodyFrame(eye, gaze, release ? 0.17 : -0.003, y)
          clearShoulders(body, setup)
          const weight = release ? 1 - MathUtils.smoothstep(i, 4, 15) : MathUtils.smoothstep(i, 4, 16)
          const goals = [-1, 1].map((side) => {
            const h = restArm(body, side, setup)
            if (!release && side === 1) {
              const carry = carryPose(body, new Quaternion(), 0, 0, 0)
              carry.point.z = Math.max(0.18, carry.point.z)
              gripHand({ ...carry, side: 1, weight: 1, curl: 1 }, h)
              h.phase = 'carry'
            }
            const point = release ? new Vector3(0.02175 + side * 0.11175, 0.036, -depth)
              : side === 1 ? new Vector3(0.14, 0.15, -depth) : new Vector3(-0.059, 0.037, 0.081 - depth)
            const axis = release ? new Vector3(0, 0, 1) : up
            const style = release ? 'bar' : side === 1 ? 'driver' : 'support'
            gripHand(manualGrip(body, side, point, axis, style, side === 1 ? 0 : 0.28, weight), h)
            h.contactPhase = release ? 'release' : 'approach'
            return h
          })
          const { report } = step(pass, body, goals, 1.5 * i, setup)
          for (const m of report.arms)
            assert.ok(m.depthMm < 1 && m.wristDeg < 60, JSON.stringify({ i, depth, y, m }))
        }
      }
    }
  }
})

test('the complete forearm fabric meets the glove seam during wrist flexion', () => {
  const coat = operatorCoat(new Group(), new Group())
  for (const y of heights) {
    const body = operator(0.15, y, 1, 0)
    const arms = [-1, 1].map((side) => {
      const goal = restArm(body, side, env)
      goal.rotation.multiply(new Quaternion().setFromAxisAngle(body.right, side * 0.72))
      return solveArm(body, goal)
    })
    coat.pose(body.chest, body.yaw, body.scale, arms)
    for (const [i, side] of ['Left', 'Right'].entries()) {
      const bone = coat.root.getObjectByName(side + ' forearm fabric')
      const edge = bone.localToWorld(new Vector3(0, 0, 0.038 - 0.26))
      const seam = new Vector3(0, 0, 0.038).applyQuaternion(arms[i].rotation).add(arms[i].wrist)
      assert.ok(edge.distanceTo(seam) < 1e-6)
    }
  }
})
