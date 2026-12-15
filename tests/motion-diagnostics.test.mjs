import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Quaternion } from 'three'
import { motionDiagnostics } from './motion-diagnostics.mjs'

test('capture measures solved wrist bend, segment length and inter-frame turn independently', () => {
  const arm = { shoulder: new Vector3(0, 0.3, 0), elbow: new Vector3(),
    wrist: new Vector3(0, 0, -0.26), rotation: new Quaternion() }
  const rig = { clearance: { arms: [{}], frame: 1 }, pose: { scale: 1 }, arms: [arm] }
  const first = motionDiagnostics(rig, undefined, 100)
  arm.rotation.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 6)
  arm.wrist.z -= 0.001
  const next = motionDiagnostics(rig, first, 116)
  assert.equal(next.dt, 16)
  for (const [key, value] of Object.entries({ elbowFlexDeg: 90, wristBendDeg: 30, boneErrorMm: 1, deltaDeg: 30 }))
    assert.ok(Math.abs(next.arms[0][key] - value) < 1e-6)
  assert.equal(first.arms[0].wristBendDeg, 0)
  assert.equal(motionDiagnostics(rig, first, 1400).arms[0].deltaDeg, 0)
})
