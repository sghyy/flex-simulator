import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import leftModel from './hands/left.glb?url&inline'
import rightModel from './hands/right.glb?url&inline'
import { handRig } from './handRig'
import { armClearance } from './armClearance'

import { operatorCoat } from './operatorCoat'
import {
  operatorMotion,
  bodyFrame,
  clearRaised,
  clearShoulders,
  restArm,
  solveArm,
  wristInRange,
  type ArmTarget,
  type OperatorPose,
  type Clearance,
} from './operatorBody'
type Hand = ReturnType<typeof handRig>
type Touch = { target: T.Vector3; commit?: () => void; miss?: () => void; from?: ArmTarget; start: number }
type BodyOptions = Clearance & {
  visible: boolean
  swing: boolean
  eyeY: number
  fast: boolean
  guided: boolean
  menuOpen: boolean
  allowTouch: boolean
}

const ease = (x: number) => T.MathUtils.smoothstep(x, 0, 1)
const approachMs = 360,
  holdMs = 90,
  retreatMs = 380

// Measure contact on the skin of the posed fingertip. The most forward
// vertex changes with wrist rotation; the XR joint sits inside the glove.
export function contactPoint(hand: Hand, normal: T.Vector3, orientation: T.Quaternion) {
  hand.pose(1)
  const mesh = hand.root.getObjectByProperty('isSkinnedMesh', true) as T.SkinnedMesh
  const local = hand.root.matrixWorld.clone().invert().multiply(mesh.matrixWorld)
  const direction = normal.clone().applyQuaternion(orientation.clone().invert())
  const vertex = new T.Vector3(),
    result = hand.tip.clone()
  let d = result.dot(direction)
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
    mesh.getVertexPosition(i, vertex).applyMatrix4(local)
    if (vertex.distanceToSquared(hand.tip) > 0.018 ** 2) continue
    const distance = vertex.dot(direction)
    if (distance < d) {
      result.copy(vertex)
      d = distance
    }
  }
  return result
}

export function operatorHands(
  camera: T.PerspectiveCamera,
  glass: (u: number, v: number) => T.Vector3,
  invalidate: () => void,
  options: () => BodyOptions,
) {
  const root = new T.Group()
  root.name = 'First person operator'
  root.visible = false
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const motion = operatorMotion()
  const clearance = armClearance()
  let report: ReturnType<typeof clearance.sample>['report'] | undefined
  let takeOver: ((body: OperatorPose, targets: ArmTarget[]) => void) | undefined
  let pair: [Hand, Hand] | undefined
  let coat: ReturnType<typeof operatorCoat> | undefined
  let touch: Touch | undefined, inspection: number | undefined, contactError: number | undefined
  let inspectionEnd: number | undefined
  let visible = false
  let arms: ReturnType<typeof solveArm>[] = []
  let lastRight: ArmTarget | undefined
  const right = new T.Vector3(),
    normal = new T.Vector3(),
    up = new T.Vector3()
  const orientation = new T.Quaternion(),
    contact = new T.Vector3()

  async function prepare(warm: (candidate: T.Group) => Promise<void>) {
    try {
      const loader = new GLTFLoader()
      const [l, r] = await Promise.all([leftModel, rightModel].map((url) => loader.loadAsync(url)))
      const leftHand = handRig(l.scene, 'left'),
        rightHand = handRig(r.scene, 'right')
      right.copy(glass(1024, 300)).sub(glass(0, 300)).normalize()
      up.copy(glass(512, 0)).sub(glass(512, 600)).normalize()
      normal.crossVectors(right, up).normalize()
      const z = normal
        .clone()
        .multiplyScalar(0.68)
        .addScaledVector(right, 0.52)
        .addScaledVector(up, -0.53)
        .normalize()
      const y = z.clone().cross(right).normalize()
      const x = y.clone().cross(z).normalize()
      orientation.setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z))
      contact.copy(contactPoint(rightHand, normal, orientation))
      rightHand.pose(0)
      coat = operatorCoat(leftHand.root, rightHand.root)
      root.add(coat.root)
      pair = [leftHand, rightHand]
      const body = bodyFrame(camera.position, new T.Vector3(0, 0, -1), 0, options().eyeY)
      const rest = ([-1, 1] as const).map((side) => solveArm(body, restArm(body, side, options())))
      coat.pose(body.chest, body.yaw, body.scale, rest)
      root.visible = true
      await warm(root)
    } catch (error) {
      console.warn('Operator gloves unavailable', error)
      coat = pair = undefined
    } finally {
      root.visible = false
    }
  }
  function clear() {
    if (visible) invalidate()
    root.visible = visible = false
    inspection = inspectionEnd = touch = lastRight = undefined
    motion.reset()
    clearance.clear()
    report = undefined
  }
  function inspect() {
    if (!coat || !options().visible || touch) return
    if (inspection !== undefined) {
      if (reduced.matches) inspection = undefined
      else inspectionEnd ??= performance.now()
    } else {
      inspection = performance.now()
      inspectionEnd = undefined
    }
    invalidate()
  }
  const enabled = () => !!coat && options().visible
  const aim = (u: number, v: number) => glass(u, v).sub(contact.clone().applyQuaternion(orientation))
  function canReach(eye: T.Vector3, direction: T.Vector3, hit?: { x: number; y: number }) {
    if (!enabled()) return true
    const frame = bodyFrame(eye, direction, Math.atan2(-direction.x, -direction.z), options().eyeY)
    // Account for the shoulders lagging the head. The actual wrist position
    // must still fit at either end of the remaining free yaw.
    const targets = hit ? [aim(hit.x, hit.y)] : [aim(0, 0), aim(0, 600), aim(1024, 0), aim(1024, 600)]
    const active = motion.pose
    const here = active && eye.distanceToSquared(active.eye) < 1e-10
    // At the destination the shoulders may still trail a guided turn by
    // the walking dead zone. Check both extremes while planning. Allow
    // sub-pixel differences between the reticle and the second click.
    const frames = here
      ? [frame, active]
      : [
          frame,
          ...[-0.055, 0.055].map((offset) => bodyFrame(eye, direction, frame.yaw + offset, options().eyeY)),
        ]
    const env = options()
    return frames.every((body) => {
      if (body !== active) clearShoulders(body, env)
      return targets.every((wrist) => wristInRange(body, wrist, here ? 0.002 : 0.005))
    })
  }
  function tap(u: number, v: number, commit: () => void, miss?: () => void) {
    if (!enabled() || reduced.matches) return commit()
    if (touch?.commit) return
    inspection = inspectionEnd = undefined
    const target = glass(u, v)
    touch = { target, commit, miss, start: performance.now(), from: lastRight }
    contactError = undefined
    invalidate()
  }
  function tick(now: number, active: boolean, paused = false, glance = 0) {
    if (!pair || !coat) return
    const opt = options()
    if (!active || !opt.visible) {
      if (visible || touch || inspection !== undefined) clear()
      return
    }
    if (paused && visible && !touch) return
    if (!opt.allowTouch) touch = undefined
    if (opt.guided || opt.menuOpen) inspection = inspectionEnd = undefined
    root.visible = visible = true
    const body = motion.sample(
      camera.position,
      camera.getWorldDirection(new T.Vector3()),
      opt.eyeY,
      now,
      opt.swing,
      opt.fast,
      reduced.matches,
    )
    clearShoulders(body, opt)
    const targets = ([-1, 1] as const).map((side) => restArm(body, side, opt))
    if (inspection !== undefined || glance > 0) {
      const ms = inspection === undefined ? 0 : now - inspection
      const down = inspectionEnd === undefined ? ms - 2580 : now - inspectionEnd
      if (down >= 420) {
        inspection = inspectionEnd = undefined
      } else {
        const lift = glance > 0 ? .88 * glance : reduced.matches ? 1 : ease(ms / 380) * (1 - ease(down / 420))
        targets.forEach((t) => {
          const goal = new T.Vector3(t.side * 0.105, -0.093, -0.32)
            .applyQuaternion(camera.quaternion)
            .add(camera.position)
          clearRaised(goal, opt)
          t.phase = 'inspect'
          t.pointing = reduced.matches ? 0 : lift * ease((ms - 640) / 470) * (1 - ease((ms - 1780) / 540))
          t.rotation.slerp(
            camera.quaternion
              .clone()
              .multiply(
                new T.Quaternion().setFromEuler(new T.Euler(1.02, t.side * 0.13, -t.side * 0.22, 'YXZ')),
              ),
            lift,
          )
          t.wrist.lerp(goal, lift)
        })
      }
    }
    const task = touch
    if (task) {
      const t = targets[1],
        ms = now - task.start
      const out = ms > approachMs + holdMs && !task.commit
      const reach = out ? 1 - ease((ms - approachMs - holdMs) / retreatMs) : ease(ms / approachMs)
      if (out && reach === 0) touch = undefined
      else {
        const from = (!out && task.from) || t
        const goal = task.target.clone().sub(contact.clone().applyQuaternion(orientation))
        t.phase = out ? 'withdraw' : ms < approachMs ? 'reach' : 'contact'
        t.wrist.lerpVectors(from.wrist, goal, reach)
        // Withdraw from the glass before crossing to the next button.
        // During the turn from a relaxed grip the knuckles sweep farther
        // forward than the fingertip in its final pose. Keep the hand
        // clear of the glass until the last part of the approach.
        const arc = from.phase === 'contact' ? 0.026 : 0.078
        t.wrist.addScaledVector(normal, arc * Math.sin(reach * Math.PI))
        t.rotation.slerpQuaternions(from.rotation, orientation, reach)
        t.pointing = T.MathUtils.lerp(from.pointing, 1, ease(reach * 1.35))
      }
    }
    takeOver?.(body, targets)
    lastRight = targets[1]
    pair.forEach((h, i) => {
      const { pointing, grip, pinch, style } = targets[i]
      h.pose(pointing, grip, pinch, style === 'bar' || style === 'driver', targets[i])
    })
    const pose = clearance.sample(body, targets, pair, opt, now, reduced.matches)
    arms = pose.arms
    report = pose.report
    coat.pose(body.chest, body.yaw, body.scale, arms, body)
    if (task?.commit && targets[1].phase === 'contact') {
      const run = task.commit
      task.commit = undefined
      contactError = pair[1].root.localToWorld(contact.clone()).distanceTo(task.target)
      if (contactError < 0.0001) run()
      else task.miss?.()
    }
    if (touch || inspection !== undefined || motion.moving || pose.moving) invalidate()
  }
  return {
    root,
    tick,
    tap,
    prepare,
    inspect,
    clear,
    canReach,
    setAction(fn: typeof takeOver) {
      takeOver = fn
    },
    cancelInspection() {
      inspection = inspectionEnd = undefined
    },
    enabled,
    get ready() {
      return !!coat
    },
    get error() {
      return contactError
    },
    get pose() {
      return motion.pose
    },
    get arms() {
      return arms
    },
    get clearance() {
      return report
    },
    get gesture() {
      return lastRight?.phase
    },
    get touching() {
      return !!touch
    },
    get pending() {
      return !!touch?.commit
    },
    get inspecting() {
      return inspection !== undefined
    },
  }
}
export type OperatorHands = ReturnType<typeof operatorHands>
