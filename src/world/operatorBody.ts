import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from 'three'
import { stepMetres } from './gait.ts'

export type OperatorPose = {
  eye: Vector3
  eyeHeight: number
  gaze: Vector3
  yaw: number
  chest: Vector3
  scale: number
  forward: Vector3
  right: Vector3
  distance: number
  swing: number
  load?: number
  clavicles?: [Vector3, Vector3]
  lean?: Vector3
  torsoTurn?: number
}
export type ArmTarget = {
  side: -1 | 1
  wrist: Vector3
  rotation: Quaternion
  pointing: number
  grip?: number
  pinch?: boolean
  weight?: number
  anchor?: Vector3
  style?: string
  padLift?: number
  elbowRoll?: number
  contactPhase?: 'approach' | 'contact' | 'release'
  phase: 'rest' | 'inspect' | 'reach' | 'contact' | 'withdraw' | 'grasp' | 'carry'
}
export type Clearance = {
  open: boolean
  bin: boolean
  openness?: number
  machineRoot?: Object3D
  mounted?: ReadonlyMap<string, Object3D>
}
const up = new Vector3(0, 1, 0)
const clamp = MathUtils.clamp
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
export function bodyFrame(eye: Vector3, gaze: Vector3, yaw: number, eyeY: number): OperatorPose {
  const eyeHeight = eyeY + 1.053
  const scale = clamp(1 + (eyeHeight - 1.57) * 0.36, 0.93, 1.105)
  const forward = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
  const right = new Vector3(-forward.z, 0, forward.x)
  const chest = eye
    .clone()
    .setY(eyeY - 0.17 * scale)
    .addScaledVector(forward, -(0.107 + 0.098 * MathUtils.smoothstep(-gaze.y, 0.57, 0.96)) * scale)
  return {
    eye: eye.clone(),
    eyeHeight,
    gaze: gaze.clone(),
    yaw,
    chest,
    scale,
    forward,
    right,
    distance: 0,
    swing: 0,
  }
}

// The camera owns the gaze. The shoulders follow only the excess angle,
// keeping the coat vertical while the head looks up or down.
export function operatorMotion() {
  let last: OperatorPose | undefined,
    at = 0,
    phase = 0,
    weight = 0,
    settling = false
  function sample(
    eye: Vector3,
    gaze: Vector3,
    eyeY: number,
    now: number,
    swing: boolean,
    fast: boolean,
    reduce: boolean,
  ) {
    const elapsed = now - at,
      dt = clamp(elapsed / 1000, 0, 0.1)
    const step = last ? Math.hypot(eye.x - last.eye.x, eye.z - last.eye.z) : 0
    const jump = !last || step > 0.35
    const heading = Math.atan2(-gaze.x, -gaze.z)
    const turn = wrap(heading - (last?.yaw ?? heading))
    const free = step > 0.0001 ? 0.055 : 0.21
    let extra = turn - clamp(turn, -free, free)
    const shoulderTurn = extra * Math.exp(-dt * 14)
    let yaw = heading
    if (last && !jump && !reduce) {
      if (Math.abs(shoulderTurn) < 0.0005) extra = 0
      yaw = heading - clamp(turn - extra + shoulderTurn, -0.72, 0.72)
      if (!extra) yaw = heading - clamp(turn, -free, free)
    }
    const body = bodyFrame(eye, gaze, yaw, eyeY)
    const travelled = jump ? 0 : step
    body.distance = (last?.distance ?? 0) + travelled
    const walking = travelled > 0.00003
    if (walking) phase += (Math.PI * travelled) / stepMetres(fast)
    const amplitude = walking ? (fast ? 1.26 : 1) : 0
    if (!swing || jump || reduce) {
      weight = phase = 0
    } else weight += (amplitude - weight) * (1 - Math.exp(-dt * (walking ? 16 : 22)))
    if (weight < 0.006 && !walking) weight = phase = 0
    body.swing = Math.sin(phase) * weight
    settling = (!reduce && Math.abs(extra) > 0.0005) || weight > 0
    at = now
    last = body
    return body
  }
  return {
    sample,
    reset() {
      last = undefined
      weight = phase = 0
      settling = false
    },
    get moving() {
      return settling
    },
    get pose() {
      return last
    },
  }
}

export function shoulderAt(body: OperatorPose, side: number) {
  const across = body.torsoTurn ? body.right.clone().applyAxisAngle(up, body.torsoTurn) : body.right
  const point = body.chest.clone().addScaledVector(across, side * 0.18 * body.scale)
  return body.clavicles ? point.add(body.clavicles[side > 0 ? 1 : 0]) : point
}

// When turning away near the bench, the shoulder behind the head may
// sweep under the folded sash. Yield towards the aisle and dip only the
// shoulder line of a tall wearer. The eye and its floor path stay fixed.
export function clearShoulders(body: OperatorPose, env: Clearance) {
  if (body.eye.z < 0.2 || body.eye.z > 0.86) return
  let shift = 0, dip = 0
  const open = MathUtils.smoothstep(env.openness ?? Number(env.open), 0.78, 1)
  for (const side of [-1, 1]) {
    const { x, y, z } = shoulderAt(body, side)
    const span = MathUtils.smoothstep(x, -0.35, -0.22) * (1 - MathUtils.smoothstep(x, 0.7, 0.82))
    shift = Math.max(shift, span * (0.285 - z))
    dip = Math.max(dip, span * open * (y - 0.503) * (1 - MathUtils.smoothstep(z, 0.35, 0.465)))
  }
  body.chest.z += shift
  body.chest.y -= dip
}

// Solve the elbow on the circle shared by two fixed-length bones.
// When a wrist lands outside the annulus, keep the bones intact.
export function solveArm(body: OperatorPose, target: ArmTarget) {
  const { scale, forward, right } = body,
    { side, rotation } = target
  const shoulder = shoulderAt(body, side)
  const dir = target.wrist.clone().sub(shoulder)
  const upper = 0.3 * scale,
    lower = 0.26 * scale,
    eps = 0.0001
  const desired = dir.length()
  if (desired < 1e-8) dir.copy(forward)
  else dir.divideScalar(desired)
  const length = clamp(desired, upper - lower + eps, upper + lower - eps)
  const wrist = shoulder.clone().addScaledVector(dir, length)
  const along = (length * length + upper * upper - lower * lower) / (2 * length)
  const bend = Math.sqrt(Math.max(0, upper * upper - along * along))
  // Transport the elbow's down-and-out direction with the reach. A
  // projection of a fixed pole collapses and flips for a lateral reach.
  // Draw the elbows in when bearing a load against the chest.
  const flare = 0.52 - 0.16 * (body.load ?? 0)
  const pole = right.clone().multiplyScalar(side * flare).sub(up)
  pole.applyQuaternion(new Quaternion().setFromUnitVectors(forward, dir))
  if (target.elbowRoll) pole.applyAxisAngle(dir, target.elbowRoll)
  const elbow = shoulder.clone().addScaledVector(dir, along).addScaledVector(pole.normalize(), bend)
  return { shoulder, elbow, wrist, rotation, reachable: Math.abs(length - desired) < 0.00001 }
}

export function wristInRange(body: OperatorPose, wrist: Vector3, margin = 0.002) {
  const d = shoulderAt(body, 1).distanceTo(wrist)
  return d >= 0.04 * body.scale + margin && d <= 0.56 * body.scale - margin
}

function handRotation(back: Vector3, dorsal: Vector3) {
  const z = back.normalize(),
    x = dorsal.cross(z).normalize(),
    y = z.clone().cross(x)
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
}

// Conservative clearances in the same world space as the deck, window
// and bench. At the side observation points the worktop lies below
// the operator. Fold the wrists up before their fingers reach the edge.
export function restArm(body: OperatorPose, side: -1 | 1, env: Clearance): ArmTarget {
  const { scale: k, right, forward, swing } = body
  const shoulder = shoulderAt(body, side)
  const advance = (0.195 + side * swing * 0.108) * k
  const wrist = shoulder
    .clone()
    .addScaledVector(right, side * 0.038 * k)
    .addScaledVector(forward, advance)
  wrist.y -= 0.51 * k - Math.max(0, (advance * advance - 0.035) * 1.12)
  const zone = (a: number, b: number, depth: number) =>
    MathUtils.smoothstep(wrist.x, a - 0.09, a) *
    (1 - MathUtils.smoothstep(wrist.x, b, b + 0.09)) *
    (1 - MathUtils.smoothstep(wrist.z, depth, depth + 0.12))
  const bench = zone(-1.57, 2.03, 0.155) * MathUtils.smoothstep(wrist.z, -1.17, -1.02)
  const bin = env.bin ? zone(0.245, 0.54, 0.383) * MathUtils.smoothstep(wrist.z, 0.03, 0.13) : 0
  const tuck = Math.max(bench, bin)
  const outsideX = wrist.x < 0.23 ? -0.285 : 0.745
  if (wrist.z < 0.185 && wrist.z > -0.73 && wrist.x > -0.285 && wrist.x < 0.745) {
    if (shoulder.z > 0.1) wrist.z = Math.max(wrist.z, 0.185)
    else if (shoulder.z < -0.615) wrist.z = Math.min(wrist.z, -0.73)
    else wrist.x = outsideX
  }
  if (tuck > 0) {
    wrist.y = Math.max(wrist.y, MathUtils.lerp(wrist.y, Math.max(shoulder.y - 0.32, 0.015), bench))
    wrist.y = Math.max(wrist.y, MathUtils.lerp(wrist.y, -0.16, bin))
    wrist.addScaledVector(right, side * 0.035 * tuck)
  }
  // Include the forearm's sweep past each post, not just the wrist.
  if (body.eye.z > 0.2) {
    const span = MathUtils.smoothstep(wrist.x, -0.445, -0.31) *
      (1 - MathUtils.smoothstep(wrist.x, 0.77, 0.905))
    wrist.z += Math.max(0, 0.193 - wrist.z) * span
  }
  const back = up
    .clone()
    .multiplyScalar(1 - tuck * 0.3)
    .addScaledVector(forward, -(0.46 + side * 0.19 * swing + 0.55 * tuck))
  const rotation = handRotation(back, right.clone().multiplyScalar(side).addScaledVector(forward, -0.15))
  return { wrist, rotation, pointing: 0, side, phase: 'rest' }
}

// Sweep against the foremost planes before lifting a hand to inspect it.
// Pull the wrist back towards the body rather than drawing over geometry.
export function clearRaised(wrist: Vector3, env: Clearance) {
  if (wrist.x > -0.26 && wrist.x < 0.72 && wrist.z > -0.08) {
    wrist.z = Math.max(wrist.z, 0.212)
    if (env.open && wrist.y > 0.355) wrist.z = Math.max(wrist.z, 0.435)
  }
  if (wrist.x > -1.57 && wrist.x < 2.03 && wrist.z < 0.16 && wrist.z > -0.98)
    wrist.y = Math.max(wrist.y, -0.05)
  if (env.bin && wrist.x > 0.22 && wrist.x < 0.56 && wrist.z < 0.44 && wrist.z > 0.04)
    wrist.y = Math.max(wrist.y, -0.24)
}
