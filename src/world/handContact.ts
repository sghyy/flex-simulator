import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { ArmTarget, OperatorPose } from './operatorBody.ts'
import { shoulderAt, solveArm } from './operatorBody.ts'

export type HandAction = {
  side: -1 | 1
  point: Vector3
  rotation: Quaternion
  weight: number
  curl: number
  pinch?: boolean
  style?: string
}

const across = new Vector3(1, 0, 0)
const up = new Vector3(0, 1, 0)
const back = new Vector3(0, 0, 1)
// Palm up, with the remaining three fingers curled away from the front
// post. Reach underneath the instrument instead of across its housing.
const probePinch = new Quaternion().setFromEuler(new Euler(0.53, 0.12, 2.55, 'YXZ'))
// Wrist to centre of the wrapped fingers, in the neutral glove frame (metres).
export function gripOffset(pinch = false, side = 1, padLift = 0) {
  return pinch ? new Vector3(-0.025 * side, -0.058, -0.118) : new Vector3(0, -0.034 - padLift, -0.077)
}
// A closed fist slopes toward the little finger.
const palmSlope = new Quaternion().setFromAxisAngle(up, 0.23)
export const handleLength = 0.133
export const restRotation = new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(back, across, up),
)
export function driverPose(point: Vector3, hand: Quaternion) {
  const rotation = hand.clone().multiply(restRotation)
  return {
    rotation,
    point: point.clone().addScaledVector(across.clone().applyQuaternion(hand), -handleLength),
  }
}
export function gripHand(action: HandAction, target: ArmTarget) {
  const { side, point, rotation, weight, curl, pinch } = action
  if (weight <= 0) return
  // On a low plate, approach with the heel above the deck lip instead
  // of pointing the wrist down through the neighbouring tile.
  const low = action.style === 'support' ? 1 - MathUtils.smoothstep(point.y, 0.09, 0.2) : 0
  const hand = pinch
    ? rotation
    : rotation.clone().multiply(low
        ? new Quaternion().setFromAxisAngle(up, side * (0.23 - low * 0.57))
        : side === 1 ? palmSlope : palmSlope.clone().invert())
  // Pick a tool from above by its sides. The fingers cannot close
  // underneath the handle until the pad has taken/released its weight.
  const lift = action.style === 'pad' ? MathUtils.clamp(-0.103 - point.y, 0, 0.034) : 0
  const wrist = point.clone().sub(gripOffset(pinch, side, lift).applyQuaternion(hand))
  // A fastener left of the LCD can still put the returning sleeve under
  // its lower edge. Use the entire lateral sweep, including the carry pose.
  const screenPass = action.style === 'driver' && point.y < 0.23
    ? MathUtils.smoothstep(Math.max(point.x, target.wrist.x), 0.335, 0.39) : 0
  target.wrist.lerp(wrist, weight)
  if (action.style && action.style !== 'handle') {
    // The rightmost deck fasteners sit under the display lip. Feed the
    // driver below the screen instead of lifting the cuff up through it.
    const arc = 0.202 + 0.084 * MathUtils.smoothstep(-target.wrist.y, 0, 0.2)
    const clearance = action.style === 'pad' ? 0.132 : MathUtils.lerp(arc, 0.017, screenPass)
    const nearDeck = 1 - MathUtils.smoothstep(point.y, 0.16, 0.35)
    target.wrist.y += clearance * nearDeck * Math.sin(Math.PI * weight)
  }
  target.rotation.slerp(hand, weight)
  target.pointing *= 1 - weight
  target.grip = weight * curl * (1 - 0.45 * lift / 0.034)
  target.padLift = lift
  target.pinch = pinch
  target.weight = weight
  target.style = action.style
  target.anchor = point
  target.phase = 'grasp'
}
// A small shift of the chest covers the last centimetres at the bench.
// Supply the exact wrist target to IK without lengthening either bone.
export function reachAtBench(body: OperatorPose, target: ArmTarget) {
  const wrist = solveArm(body, target).wrist
  body.chest.add(target.wrist.clone().sub(wrist).clampLength(0, 0.13))
}
// Each wrist defines a ball of reachable shoulder positions. Project the
// shared chest shift back into both balls, with a cap on forward lean.
// A mean of the two errors can leave the farther hand off the object.
export function leanToContacts(body: OperatorPose, goals: ArmTarget[]) {
  const origin = body.chest.clone()
  let inside = 0
  for (const { anchor, weight } of goals) {
    if (anchor) inside = Math.max(inside, (weight ?? 0) * MathUtils.smoothstep(-anchor.z, 0, 0.1))
  }
  // Raise the shoulders slightly when a short wearer reaches over
  // the front lip, or stoop beneath the raised window when tall.
  const shrug = MathUtils.clamp(0.247 - origin.y, 0, 0.053)
  const stoop = MathUtils.clamp(origin.y - 0.49, 0, 0.02)
  body.chest.y += inside * (shrug - stoop)
  // A perfectly straight elbow has no room to swing past a door post.
  // Keep a little flexion for deep grasps where possible, then satisfy
  // both hard reach constraints under the same total lean limit.
  for (const target of goals) {
    if (!target.anchor || target.phase !== 'grasp') continue
    const room = MathUtils.smoothstep(0.16 - target.wrist.z, 0, 0.21)
    if (!room) continue
    const axis = target.wrist.clone().sub(shoulderAt(body, target.side))
    const reserve = Math.max(0, axis.length() - 0.533 * body.scale)
    body.chest.addScaledVector(axis.normalize(), reserve * room * (target.weight ?? 1))
    body.chest.sub(origin).clampLength(0, 0.26).add(origin)
  }
  for (let pass = 0; pass < 4; pass++) {
    let worst = 0,
      shift: Vector3 | undefined
    for (const target of goals) {
      if (target.phase !== 'grasp') continue
      const error = target.wrist.clone().sub(solveArm(body, target).wrist)
      if (error.lengthSq() > worst) {
        worst = error.lengthSq()
        shift = error
      }
    }
    if (!shift || worst < 1e-10) break
    body.chest.add(shift).sub(origin).clampLength(0, 0.26).add(origin)
  }
}
export function heldPose(wrist: Vector3, hand: Quaternion, padLift = 0) {
  return driverPose(
    wrist.clone().add(gripOffset(false, 1, padLift).applyQuaternion(hand)),
    hand.clone().multiply(palmSlope.clone().invert()),
  )
}
export function palmFrame(axis: Vector3, elbow: Vector3) {
  const x = axis.clone().normalize()
  if (x.lengthSq() < 0.01) x.copy(across)
  const y = elbow.clone().cross(x)
  if (y.lengthSq() < 0.00001) y.crossVectors(Math.abs(x.y) < 0.8 ? up : back, x)
  y.normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)))
}

export function manualGrip(
  body: OperatorPose,
  side: -1 | 1,
  point: Vector3,
  axis: Vector3,
  style: string,
  twist: number,
  weight: number,
): HandAction {
  const toward = shoulderAt(body, side).sub(point)
  const pinch = style === 'pinch' || style === 'plug'
  // The screwdriver turns through multiple revolutions. Twist here is a
  // limited wrist excursion with regrips, never the driver's shaft angle.
  let rotation: Quaternion
  if (pinch) {
    const z = toward.normalize()
    const x = body.right.clone().addScaledVector(z, -z.dot(body.right))
    if (x.lengthSq() < 0.01) x.copy(body.forward)
    rotation = palmFrame(x, z)
    if (style === 'pinch') rotation.multiply(probePinch)
    if (twist) rotation.premultiply(new Quaternion().setFromAxisAngle(
      axis.clone().normalize(), MathUtils.clamp(twist, -0.7, 0.7),
    ))
  } else if (style === 'bar') {
    // Approach the caddy's two front-to-back rails from above. The
    // thumbs face inward and the wrists approach from outside the lift.
    const x = axis.clone().normalize()
    if (x.dot(back) * side < 0) x.negate()
    // The narrow rails only fit the central fingers. Hook diagonally
    // rather than folding the entire forearm over a vertical wrist.
    x.addScaledVector(up, -side * 0.92).addScaledVector(body.right, 0.27)
    rotation = palmFrame(x, toward.addScaledVector(up, 0.16).addScaledVector(body.forward, -0.34))
  } else {
    const x = axis.clone().normalize()
    if (style === 'support') x.multiplyScalar(-side)
    if (style === 'handle' && x.dot(body.right) < 0) x.negate()
    const hint = body.forward
      .clone()
      .multiplyScalar(-0.38)
      .addScaledVector(body.right, side * 0.12)
    if (style === 'driver') hint.y = -0.12
    const z = toward.multiplyScalar(0.65).add(hint)
    rotation = palmFrame(x, z)
    rotation.multiply(new Quaternion().setFromAxisAngle(across, MathUtils.clamp(twist, -0.9, 0.9)))
  }
  const curl = style === 'support' ? 0.61 : style === 'bar' || style === 'driver' ? 1 : 0.95
  return { side, point, rotation, weight, curl, pinch, style }
}

export type Station = 'tray' | 'pad' | 'handle'
export type HeldObject = 'tray' | 'pad' | 'hand' | 'borrowed'
export function carryPose(
  body: OperatorPose,
  camera: Quaternion,
  lift: number,
  roll: number,
  tilt: number,
) {
  const { eye, forward, right, yaw, swing } = body
  const grip = eye
    .clone()
    .addScaledVector(right, 0.18)
    .addScaledVector(forward, 0.335 + 0.027 * swing)
  grip.y -= 0.369 * body.scale - 0.014 * Math.abs(swing)
  const inspect = new Vector3(0.044, -0.052, -0.295).applyQuaternion(camera).add(eye)
  const lean = palmFrame(new Vector3(0.6, -0.72, -0.18), new Vector3(0.7, -0.3, 0.9))
  const raised = camera
    .clone()
    .multiply(lean)
    .multiply(new Quaternion().setFromAxisAngle(up, tilt))
    .multiply(new Quaternion().setFromAxisAngle(across, 0.07 + roll))
  const rotation = new Quaternion()
    .setFromAxisAngle(up, yaw)
    .multiply(palmFrame(new Vector3(0.64, -0.51, 0.59), new Vector3(0.27, 0.43, 1)))
  return { point: grip.lerp(inspect, lift), rotation: rotation.slerp(raised, lift) }
}
export function postureDrop(eyeY: number, site: Station) {
  // The reach envelope is calibrated to the lip and the top drawer only.
  const target = site === 'handle' ? 0.206 : site === 'tray' ? 0.194 : 0.348
  return Math.max(0, eyeY - target)
}
