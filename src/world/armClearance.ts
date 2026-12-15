import { Box3, MathUtils, Matrix4, Mesh, Quaternion, Vector3, type Object3D } from 'three'
import { gripOffset } from './handContact.ts'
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
  ) {
    const { anchor, style, side, phase } = t
    const weight = t.weight ?? (phase === 'contact' ? 1 : 0)
    let moving = false
    const previous = ready && dt > 0
    // Only manual grasps are adjustable. Other poses may own the driver
    // transform or the exact measured fingertip contact on the glass.
    const fixedGrip = anchor && style && style !== 'pad' && weight > 0.999
    const offset = gripOffset(t.pinch, side, t.padLift)
    function align(rotation: Quaternion) {
      t.rotation.copy(rotation)
      t.wrist.copy(anchor!).sub(sample.copy(offset).applyQuaternion(rotation))
    }
    if (fixedGrip) {
      // A small reorientation about the grip axis can free the knuckles
      // while the contact stays planted. Don't bend the screwdriver.
      if (style === 'support' || t.pinch) {
        check.reset()
        let cost = check.scanHand(obstacles, t, t.wrist, fingers, 0.003)
        if (cost > 0) {
          const original = t.rotation.clone()
          const spin = t.pinch ? v(0, 0, 1) : v(1, 0, 0)
          let best = original
          for (const angle of [0.22, -0.22, 0.43, -0.43]) {
            const next = original.clone().multiply(new Quaternion().setFromAxisAngle(spin, angle))
            align(next)
            if (!solveArm(body, t).reachable) continue
            check.reset()
            const score = check.scanHand(obstacles, t, t.wrist, fingers, 0.003) + Math.abs(angle) * 0.008
            if (score < cost) {
              cost = score
              best = next
            }
          }
          align(best)
        }
      }
    }
    // A support may disappear at a step boundary. Keep the hand on a
    // bounded path back to rest, even when there is no subsequent action.
    // The free-tool and touch animations already control their own arcs.
    let returning = false
    if (previous && ((style && style !== 'pad') || (releasing && phase === 'rest'))) {
      if (prior.angleTo(t.rotation) > 11 * dt) {
        const q = prior.clone().rotateTowards(t.rotation, 11 * dt)
        if (fixedGrip) align(q)
        else t.rotation.copy(q)
        returning = true
      }
      if (weight < 1 && weight <= priorWeight && priorWrist.distanceTo(t.wrist) > 3.4 * dt) {
        t.wrist.sub(priorWrist).setLength(3.4 * dt).add(priorWrist)
        returning = true
      }
      moving = returning
    }
    releasing = !!style || returning
    priorWeight = weight
    // Keep requested and solved wrists separate. A blocked rest pose
    // must settle rather than trying to push through a barrier forever.
    priorWrist.copy(t.wrist)

    let arm = solveArm(body, t)
    if (phase === 'rest' || (phase === 'inspect' && !anchor) || (style && weight < 0.999)) {
      const free = 1 - MathUtils.smoothstep(weight, 0.45, 1)
      for (let pass = 0; pass < 3; pass++) {
        check.reset()
        const depth = check.scanHand(obstacles, t, arm.wrist, fingers, 0.004)
        if (depth < 1e-5) break
        t.wrist.copy(arm.wrist).addScaledVector(check.push, free * depth)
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
    let cost = check.scanSleeve(obstacles, arm, body.scale, 0.008)
    let best = 0
    if (cost > 0) {
      for (const angle of [0.22, -0.22, 0.44, -0.44, 0.72, -0.72, 1.04, -1.04, 1.38, -1.38]) {
        setRoll(angle)
        check.reset()
        const penalty = 0.006 * Math.abs(angle) + (previous ? 0.002 * Math.abs(roll - angle) : 0)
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
    return { arm, moving, report: { side, phase, style, weight, driftMm, turnDeg, ...check.result() } }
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
    const dt = reduced || elapsed > 0.25 ? 0 : Math.max(0, elapsed)
    last = now
    const samples = targets.map((t, i) => controls[i].solve(body, t, hands[i].fingers, obstacles, dt))
    return {
      arms: samples.map((s) => s.arm),
      moving: samples.some((s) => s.moving),
      report: { frame: ++frame, arms: samples.map((s) => s.report) },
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
