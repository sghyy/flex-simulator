import { MathUtils, Quaternion, Vector3 } from 'three'
import type { solveArm } from './operatorBody.ts'

type Arm = ReturnType<typeof solveArm>
const upper = new Vector3(), lower = new Vector3(), local = new Vector3()
const inverse = new Quaternion()
const radians = MathUtils.degToRad, degrees = MathUtils.radToDeg

// +Z in the glove is the direction back along the middle metacarpal.
// Express the forearm in that frame so twisting a tool does not count as
// bending the wrist. The X component is deviation toward the thumb/pinky.
function forearm(arm: Arm) {
  return local.subVectors(arm.elbow, arm.wrist).normalize()
    .applyQuaternion(inverse.copy(arm.rotation).invert())
}

export function jointAngles(arm: Arm, scale: number) {
  upper.subVectors(arm.elbow, arm.shoulder)
  lower.subVectors(arm.wrist, arm.elbow)
  const { x, z } = forearm(arm)
  return {
    shoulderDeg: degrees(Math.acos(MathUtils.clamp(-upper.y / upper.length(), -1, 1))),
    elbowDeg: degrees(upper.angleTo(lower)),
    wristDeg: degrees(Math.acos(MathUtils.clamp(z, -1, 1))),
    sideDeg: degrees(Math.asin(Math.min(1, Math.abs(x)))),
    lengthErrorMm: 1000 * Math.max(
      Math.abs(upper.length() - 0.3 * scale), Math.abs(lower.length() - 0.26 * scale),
    ),
  }
}

// Animation preferences, expressed as a cost in metres alongside contact
// depth. They leave freedom for a turned driver, but favour a stacked
// wrist and forearm under a heavy part. They never move a contact point.
export function wristCost(arm: Arm, load: number) {
  const { x, z } = forearm(arm)
  const side = Math.max(0, Math.abs(x) - (0.46 - 0.15 * load))
  const bend = Math.max(0, (0.72 + 0.11 * load) - z)
  return 0.09 * side * side + 0.06 * bend * bend
}

// Swing the palm just enough to fit the forearm in a comfortable cone,
// retaining the existing twist. The caller solves the elbow again if the
// hand is pivoting about a grip instead of the wrist.
export function relaxWrist(arm: Arm, load: number) {
  const { x, y, z } = forearm(arm)
  const limitX = Math.sin(radians(28 - 7 * load))
  const limitZ = Math.cos(radians(48 - 10 * load))
  if (Math.abs(x) <= limitX && z >= limitZ) return
  const xx = MathUtils.clamp(x, -limitX, limitX)
  const limitY = Math.sqrt(Math.max(0, 1 - xx * xx - limitZ * limitZ))
  const yy = MathUtils.clamp(y, -limitY, limitY)
  const desired = new Vector3(xx, yy, Math.sqrt(1 - xx * xx - yy * yy))
  return arm.rotation.clone().multiply(new Quaternion().setFromUnitVectors(desired, local))
}
