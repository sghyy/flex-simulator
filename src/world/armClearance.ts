import { Box3, MathUtils, Matrix4, Mesh, Quaternion, Vector3, type Object3D } from 'three'
import { gripOffset } from './handContact.ts'
import { jointAngles, relaxWrist, wristCost } from './armPosture.ts'
import { solveArm, type ArmTarget, type Clearance, type OperatorPose } from './operatorBody.ts'

type Joints = ReturnType<typeof solveArm>
type Finger = { centre: Vector3; radius: number }
type Region = 'finger' | 'palm' | 'wrist' | 'cuff' | 'forearm' | 'upperArm'
type Barrier = { name: string; bounds: Box3; inverse?: Matrix4; world?: Matrix4 }
const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
function box(name: string, x: number, y: number, z: number, X: number, Y: number, Z: number): Barrier {
  return { name, bounds: new Box3(v(x, y, z), v(X, Y, Z)) }
}

// Metres, GLB coordinates. Only solid portions of the front are included.
// The aperture must remain open for the arms. The screen is a separate
// obstacle so the touching index finger alone may meet the glass.
const fixed = [
  box('leftPost', -0.203, -0.138, 0.017, -0.146, 0.664, 0.084),
  box('rightPost', 0.612, -0.138, 0.017, 0.667, 0.664, 0.084),
  box('fascia', -0.146, -0.093, 0.079, 0.611, -0.007, 0.082),
  box('display', 0.447, 0.28, 0.065, 0.641, 0.41, 0.099),
  box('worktop', -1.568, -0.195, -0.974, 2.032, -0.153, 0.1),
]
const bin = box('bin', 0.224, -1.053, 0.113, 0.561, -0.3895, 0.375)

// Reference only visible installed pieces. Split composite assemblies at
// their exported children so an external tower cannot close off an entire
// deck row. Only a new or relocated piece needs a walk over its meshes.
function clearanceMap() {
  const cache = new WeakMap<Object3D, Barrier & { matrix: Matrix4; nozzle?: Barrier }>()
  const obstacles: Barrier[] = []
  let device: Object3D | undefined
  let glazing: Mesh[] = []
  function mounted(piece: Object3D) {
    if (!piece.visible || /^mod-(front|side|cover-|hepa)/.test(piece.name)) return
    let entry = cache.get(piece)
    if (!entry || !entry.matrix.equals(piece.matrixWorld)) {
      const bounds = new Box3(), nozzle = new Box3(), tmp = new Box3()
      piece.traverseVisible((o) => {
        if (!(o instanceof Mesh) || o.userData.target) return
        const geo = o.geometry
        if (!geo.boundingBox) geo.computeBoundingBox()
        // The tube below a narrow tool is much slimmer than the housing.
        // One full-height box would block the pinch at the probe collar.
        const box = /nozzle/i.test(o.name) ? nozzle : bounds
        if (geo.boundingBox) box.union(tmp.copy(geo.boundingBox).applyMatrix4(o.matrixWorld))
      })
      entry = { name: piece.name, bounds, matrix: piece.matrixWorld.clone() }
      if (!nozzle.isEmpty()) entry.nozzle = { name: piece.name + '.nozzle', bounds: nozzle }
      cache.set(piece, entry)
    }
    if (!entry.bounds.isEmpty()) obstacles.push(entry)
    if (entry.nozzle) obstacles.push(entry.nozzle)
  }
  function panel(mesh: Mesh) {
    if (!mesh.visible || !mesh.parent?.visible) return
    let entry = cache.get(mesh)
    if (!entry || !entry.matrix.equals(mesh.matrixWorld)) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
      const matrix = mesh.matrixWorld.clone()
      const world = new Matrix4().extractRotation(matrix).copyPosition(matrix)
      const inverse = world.clone().invert()
      const bounds = mesh.geometry.boundingBox!.clone().applyMatrix4(inverse.clone().multiply(matrix))
      entry = { name: 'window', bounds, inverse, world, matrix }
      cache.set(mesh, entry)
    }
    obstacles.push(entry)
  }
  return (env: Clearance) => {
    obstacles.length = 0
    obstacles.push(...fixed)
    if (env.bin) obstacles.push(bin)
    if (env.machineRoot !== device) {
      device = env.machineRoot
      glazing = []
      for (const leaf of ['UPPER', 'LOWER']) {
        const pane = device?.getObjectByName('FRONT_DOOR_CLEAR_PC_' + leaf)
        const mesh = pane?.getObjectByProperty('isMesh', true)
        if (mesh instanceof Mesh) glazing.push(mesh)
      }
    }
    for (const mesh of glazing) panel(mesh)
    if (env.mounted) for (const root of env.mounted.values()) {
      if (!root.visible || !root.parent?.visible) continue
      for (const part of root.children) mounted(part)
    }
    return obstacles
  }
}

// Sphere against a box in the box's own metre frame. When its centre is
// already inside, move towards the nearest face instead of normalising zero.
const local = new Vector3(), normal = new Vector3()
function contact(obstacle: Barrier, point: Vector3, radius: number) {
  const { bounds, inverse, world } = obstacle
  const { min, max } = bounds
  local.copy(point)
  if (inverse) local.applyMatrix4(inverse)
  const { x, y, z } = local
  if (x < min.x - radius || x > max.x + radius ||
      y < min.y - radius || y > max.y + radius ||
      z < min.z - radius || z > max.z + radius) return 0
  bounds.clampPoint(local, normal)
  normal.subVectors(local, normal)
  const d2 = normal.lengthSq()
  if (d2 >= radius * radius) return 0
  let depth = radius
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2)
    normal.divideScalar(d)
    depth -= d
  } else {
    const margin = Math.min(x - min.x, max.x - x, y - min.y, max.y - y, z - min.z, max.z - z)
    depth += margin
    if (margin === x - min.x || margin === max.x - x) normal.set(margin === x - min.x ? -1 : 1, 0, 0)
    else if (margin === y - min.y || margin === max.y - y) normal.set(0, margin === y - min.y ? -1 : 1, 0)
    else normal.set(0, 0, margin === z - min.z ? -1 : 1)
  }
  if (world) normal.transformDirection(world)
  return depth
}

const palm = [
  v(0, 0, 0), v(0, 0, 0.044),
  v(-0.014, 0, -0.032), v(0.014, 0, -0.032),
  v(-0.022, 0, -0.066), v(0, 0, -0.066), v(0.022, 0, -0.066),
]
const radii = [0.026, 0.035, 0.021, 0.021, 0.019, 0.019, 0.019]
const sample = new Vector3()
const handAxes = [v(1, 0, 0), v(0, 1, 0), v(0, 0, 1)]
// Inverse of the palm slope in gripHand. Roll around the shaft, not the
// world vertical, even when a screw lies flat on the carriage.
const shaft = [-1, 1].map((side) => v(Math.cos(0.23), 0, side * Math.sin(0.23)))
const fromWrist = new Vector3(), otherAxis = new Vector3()

// Project the working forearm onto the bracing one. Seven samples against
// a single tapered capsule are sufficient and require no allocations.
function crossedSleeves(arm: Joints, brace: Joints, scale: number) {
  otherAxis.subVectors(brace.elbow, brace.wrist)
  const inverse = 1 / otherAxis.lengthSq()
  let depth = 0
  for (let i = 0; i <= 6; i++) {
    const u = i / 6
    fromWrist.lerpVectors(arm.wrist, arm.elbow, u).sub(brace.wrist)
    const t = MathUtils.clamp(fromWrist.dot(otherAxis) * inverse, 0, 1)
    const radius = (0.07 + 0.023 * (u + t)) * scale
    depth = Math.max(depth, radius - fromWrist.addScaledVector(otherAxis, -t).length())
  }
  return depth
}
function probe() {
  let depth = 0, obstacle = '', region: Region | undefined
  const push = new Vector3()
  function sphere(
    obstacles: Barrier[], part: Region, centre: Vector3, radius: number, touching?: string,
  ) {
    for (const obj of obstacles) {
      if (obj.name === touching) continue
      const overlap = contact(obj, centre, radius)
      if (overlap <= depth) continue
      depth = overlap
      obstacle = obj.name
      region = part
      push.copy(normal)
    }
  }
  function scanHand(
    obstacles: Barrier[], target: ArmTarget, wrist: Vector3, fingers: readonly Finger[], margin: number,
  ) {
    const { rotation, phase } = target
    const pull = target.style === 'handle' ? 'window' : undefined
    const screen = phase === 'contact' || phase === 'reach' || phase === 'withdraw'
    for (let i = 0; i < palm.length; i++) {
      sample.copy(palm[i]).applyQuaternion(rotation).add(wrist)
      sphere(obstacles, i === 0 ? 'wrist' : i === 1 ? 'cuff' : 'palm',
        sample, radii[i] + margin, i > 1 ? pull : undefined)
    }
    for (let i = 0; i < fingers.length; i++) {
      const finger = fingers[i]
      sample.copy(finger.centre).applyQuaternion(rotation).add(wrist)
      // XR links are in thumb/index/middle/ring/little order, four per finger.
      sphere(obstacles, 'finger', sample, finger.radius + margin, screen && i === 7 ? 'display' : pull)
    }
    return depth
  }
  function scanSleeve(obstacles: Barrier[], arm: Joints, scale: number, margin: number) {
    // Overlapping samples match the tapered profile of operatorCoat.
    for (let i = 1; i <= 6; i++) {
      sample.lerpVectors(arm.wrist, arm.elbow, i / 6)
      sphere(obstacles, i === 1 ? 'cuff' : 'forearm', sample, (0.037 + i * 0.0035) * scale + margin)
    }
    for (let i = 1; i <= 6; i++) {
      sample.lerpVectors(arm.elbow, arm.shoulder, i / 6)
      sphere(obstacles, 'upperArm', sample, (0.057 + i * 0.0015) * scale + margin)
    }
    return depth
  }
  function reset() {
    depth = 0
    region = undefined
    obstacle = ''
  }
  function result() {
    return { region, obstacle, depthMm: depth * 1000 }
  }
  return { scanHand, scanSleeve, result, reset, push }
}

// Retain both bone lengths by rolling the elbow around the shoulder-to-
// wrist line. Never push a planted hand off its object to relieve a sleeve.
function armMotion() {
  const check = probe()
  let roll = 0
  const axis = new Vector3(), neutral = new Vector3()
  const prior = new Quaternion()
  const priorWrist = new Vector3()
  let ready = false, releasing = false, priorWeight = 0
  function solve(
    body: OperatorPose, t: ArmTarget, fingers: readonly Finger[], obstacles: Barrier[], dt: number,
    brace?: Joints,
  ) {
    const { anchor, style, side, phase, contactPhase } = t
    const weight = t.weight ?? (phase === 'contact' ? 1 : 0)
    const load = (body.load ?? 0) * weight
    let moving = false
    const previous = ready && dt > 0
    const fixedGrip = !!anchor && weight > 0.999
    const screen = phase === 'contact' || phase === 'reach' || phase === 'withdraw'
    const rigid = style === 'driver' || style === 'handle' || style === 'drawer'
    const transfer = phase === 'grasp' && (style === 'pad' || !style)
    const lift = transfer && anchor ? style === 'pad'
      ? MathUtils.smoothstep(anchor.y, -0.098, -0.02)
      : MathUtils.smoothstep(anchor.y, -0.279, -0.187) : 1
    const offset = gripOffset(t.pinch, side, t.padLift)
    // Preserve the palm centre along the approach arc too. Starting the
    // grip correction only at 100% would briefly push the knuckles through
    // a part on the last frame of approach and first frame of release.
    const pivot = fixedGrip ? anchor : anchor && weight > 0.8
      ? offset.clone().applyQuaternion(t.rotation).add(t.wrist) : undefined
    function align(rotation: Quaternion) {
      t.rotation.copy(rotation)
      t.wrist.copy(pivot!).sub(sample.copy(offset).applyQuaternion(rotation))
    }
    // Do not disturb a measured fingertip contact or turn the tool in its
    // tray. An unloaded hand, including the approach and release, can turn
    // at the wrist. Planted palms can only pivot around the contact.
    if (!screen && !pivot && (phase !== 'grasp' || style)) {
      const relaxed = relaxWrist(solveArm(body, t), load)
      if (relaxed) t.rotation.slerp(relaxed, 1 - MathUtils.smoothstep(weight, 0.68, 0.95))
    } else if (pivot && lift > 0) {
      const initial = solveArm(body, t)
      const original = t.rotation.clone()
      const best = original.clone()
      // A brace at the edge of a low tile needs room for the sleeve as
      // well as the fingers. Give the elbow room to roll on its own
      // before paying the full cost of changing the palm's orientation.
      function obstruction(joints: Joints) {
        check.reset()
        const palm = check.scanHand(obstacles, t, joints.wrist, fingers, 0.005)
        if (style !== 'support') return palm
        check.reset()
        const overLip = MathUtils.smoothstep(joints.wrist.z, -0.175, -0.025) *
          (1 - MathUtils.smoothstep(joints.wrist.z, 0.11, 0.24))
        return palm + 0.32 * check.scanSleeve(obstacles, joints, body.scale, 0.009)
          + overLip * Math.max(0, 0.065 - joints.wrist.y)
      }
      const depth = obstruction(initial)
      let cost = depth + wristCost(initial, load) + (initial.reachable ? 0 : 0.04)
      function tryPose(next: Quaternion) {
        align(next)
        const trial = solveArm(body, t)
        if (!trial.reachable) return
        const score = obstruction(trial)
          + wristCost(trial, load) + original.angleTo(next) * 0.002
        if (score < cost) {
          best.copy(next)
          cost = score
        }
      }
      if (!rigid) {
        const relaxed = relaxWrist(initial, load)
        if (relaxed) tryPose(original.clone().rotateTowards(relaxed, t.pinch ? 0.38 : 0.8).slerp(original, 1 - lift))
      }
      // On a crowded deck it may be the little finger against a stacker
      // plate or the cuff near a post. Search in the palm frame. A rigid
      // bar has one free axis; a support can also tip toward the thumb.
      if (lift === 1 && (depth > 0 || (rigid && cost > 0.002))) {
        for (const spin of rigid ? [shaft[side > 0 ? 1 : 0]] : handAxes) {
          for (const angle of [0.22, -0.22, 0.43, -0.43, 0.62, -0.62]) {
            tryPose(original.clone().multiply(new Quaternion().setFromAxisAngle(spin, angle)))
          }
        }
      }
      align(best)
    }
    // A support may disappear at a step boundary. Keep the hand on a
    // bounded path back to rest, even when there is no subsequent action.
    // Carry and mat poses sometimes immediately follow a driver stroke.
    // They inherit the same turn limit across that boundary.
    let returning = false
    if (previous && !screen && (anchor || releasing)) {
      // A direct line to a hanging hand crosses the front lip. Release
      // inside the opening, draw the glove out, then drop the forearm.
      if (phase === 'rest' && priorWrist.z < 0.184 && priorWrist.z > -0.5 &&
        priorWrist.x > -0.16 && priorWrist.x < 0.62 && t.wrist.z >= 0.19 && t.wrist.y < 0.085) {
        t.wrist.set(priorWrist.x, 0.106, 0.204)
        returning = true
      }
      const travel = (phase === 'rest' ? 2.25 : 3.4) * dt
      if (weight < 1 && weight <= priorWeight && priorWrist.distanceTo(t.wrist) > travel) {
        t.wrist.sub(priorWrist).setLength(travel).add(priorWrist)
        returning = true
      }
      if (returning && phase === 'rest') {
        const next = relaxWrist(solveArm(body, t), 0)
        if (next) t.rotation.copy(next)
      }
      // Don't spend an entire stalled frame's accumulated rotation on
      // the next image. Keep the contact pivot fixed as the wrist catches up.
      const step = (10.5 - 3 * load) * Math.min(dt, 1 / 24)
      if (prior.angleTo(t.rotation) > step) {
        const q = prior.clone().rotateTowards(t.rotation, step)
        if (pivot) align(q)
        else t.rotation.copy(q)
        returning = true
      }
      moving = returning
    }
    releasing = !!anchor || returning
    priorWeight = weight
    // Keep requested and solved wrists separate. A blocked rest pose
    // must settle rather than trying to push through a barrier forever.
    priorWrist.copy(t.wrist)

    let arm = solveArm(body, t)
    if (fixedGrip && !arm.reachable) {
      // A constrained turn can put a newly planted hand a few mm beyond
      // its pre-planned reach. Protract just this clavicle, leaving the
      // other hand, the shared chest and both bone lengths unchanged.
      const axis = t.wrist.clone().sub(arm.shoulder)
      const extra = axis.length() - 0.555 * body.scale
      if (extra > 0 && extra < 0.048 * body.scale) {
        const shifts = body.clavicles ??= [new Vector3(), new Vector3()]
        shifts[side > 0 ? 1 : 0].addScaledVector(axis.normalize(), extra).clampLength(0, 0.061 * body.scale)
        arm = solveArm(body, t)
      }
    }
    if (phase === 'rest' || (phase === 'inspect' && !anchor) || (style && weight < 0.999)) {
      const free = 1 - MathUtils.smoothstep(weight, 0.45, 1)
      for (let pass = 0; pass < 5; pass++) {
        check.reset()
        const depth = check.scanHand(obstacles, t, arm.wrist, fingers, 0.004)
        if (depth < 1e-5) break
        if (check.result().obstacle === 'fascia' && arm.wrist.z > 0.16) {
          // Separate the entire glove from the lip on the aisle side
          // rather than squeezing one finger after another through it.
          t.wrist.copy(arm.wrist)
          t.wrist.z += (depth + 0.008) * free
        } else t.wrist.copy(arm.wrist).addScaledVector(check.push, free * depth)
        arm = solveArm(body, t)
      }
    }

    // The sampled minimum is biased towards the current bend, then towards
    // neutral. Only request extra frames until the residual turn settles.
    axis.subVectors(arm.wrist, arm.shoulder).normalize()
    neutral.subVectors(arm.elbow, arm.shoulder)
    const setRoll = (angle: number) =>
      arm.elbow.copy(neutral).applyAxisAngle(axis, angle).add(arm.shoulder)
    check.reset()
    const stress = () => screen ? 0 : wristCost(arm, load) +
      (brace ? 0.65 * crossedSleeves(arm, brace, body.scale) : 0)
    let cost = check.scanSleeve(obstacles, arm, body.scale, 0.008) + stress()
    let best = 0
    if (cost > 0) {
      for (const angle of [0.22, -0.22, 0.44, -0.44, 0.72, -0.72, 1.04, -1.04, 1.38, -1.38, 1.55, -1.55]) {
        setRoll(angle)
        check.reset()
        const penalty = 0.003 * Math.abs(angle) + (previous ? 0.003 * Math.abs(roll - angle) : 0) + stress()
        const score = check.scanSleeve(obstacles, arm, body.scale, 0.008) + penalty
        if (score + 0.0001 < cost) {
          best = angle
          cost = score
        }
      }
    }
    roll = previous ? roll + MathUtils.clamp(best - roll, -7 * dt, 7 * dt) : best
    moving ||= Math.abs(best - roll) > 0.0001
    setRoll(roll)
    check.reset()
    check.scanHand(obstacles, t, arm.wrist, fingers, 0)
    check.scanSleeve(obstacles, arm, body.scale, 0)
    const driftMm = anchor
      ? offset.applyQuaternion(t.rotation).add(arm.wrist).distanceTo(anchor) * 1000
      : 0
    const turnDeg = previous ? MathUtils.radToDeg(prior.angleTo(t.rotation)) : 0
    prior.copy(t.rotation)
    ready = true
    const turnRateDeg = previous ? turnDeg / dt : 0
    return { arm, moving, report: {
      side, phase, style, contactPhase, weight, driftMm, turnDeg, turnRateDeg,
      ...jointAngles(arm, body.scale), ...check.result(),
    } }
  }
  return {
    solve,
    clear() {
      ready = false
      roll = 0
    },
  }
}

export function armClearance() {
  const map = clearanceMap()
  const controls = [armMotion(), armMotion()]
  let frame = 0, last = 0
  function sample(
    body: OperatorPose, targets: ArmTarget[], hands: { fingers: readonly Finger[] }[],
    environment: Clearance, now: number, reduced: boolean,
  ) {
    const obstacles = map(environment)
    const elapsed = (now - last) * 0.001
    const dt = reduced ? 0 : Math.max(0, elapsed)
    last = now
    let brace: Joints | undefined
    const samples = targets.map((t, i) => {
      const result = controls[i].solve(body, t, hands[i].fingers, obstacles, dt, t.style === 'driver' ? brace : undefined)
      if (t.style === 'support') brace = result.arm
      return result
    })
    return {
      arms: samples.map((s) => s.arm),
      moving: samples.some((s) => s.moving),
      report: { frame: ++frame, time: now, arms: samples.map((s) => s.report) },
    }
  }
  return {
    sample,
    clear() {
      controls.forEach((control) => control.clear())
      last = 0
    },
  }
}
