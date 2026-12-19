import { doorMotion } from '../motion/controls.ts'
import { MathUtils, Quaternion, Vector3, type Object3D, type PerspectiveCamera } from 'three'

export type Grip = {
  side: -1 | 1
  role?: 'lead' | 'brace'
  phase?: 'approach' | 'contact' | 'release'
  point: Vector3
  axis: Vector3
  style: 'pinch' | 'driver' | 'support' | 'handle' | 'plug' | 'bar'
  weight: number
  twist: number
}
export type ActionPrompt = {
  id: string
  kind:
    | 'open'
    | 'close'
    | 'take'
    | 'place'
    | 'remove'
    | 'tighten'
    | 'loosen'
    | 'connect'
    | 'probe'
    | 'returnProbe'
  point: Vector3
  radius: number
}
export type HandFrame = {
  grips: Grip[]
  marker?: ActionPrompt
  tool?: Object3D
  // A movable preview node. Its parent and final pose still belong to the
  // installation timeline. The bench borrows its current pose for transfer.
  payload?: Object3D
  solid?: () => void
  departing?: boolean
}

export function contactPhase(weight: number, approaching: boolean): Grip['phase'] {
  return weight >= 1 ? 'contact' : approaching ? 'approach' : 'release'
}

export function grip(
  point: Vector3,
  style: Grip['style'],
  weight: number,
  side: -1 | 1 = 1,
  axis = new Vector3(0, 1, 0),
  twist = 0,
  role: Grip['role'] = side === -1 && (style === 'support' || style === 'handle' || style === 'bar') ? 'brace' : 'lead',
  phase: Grip['phase'] = contactPhase(weight, true),
): Grip {
  return { point, style, side, axis, twist, weight: MathUtils.clamp(weight, 0, 1), role, phase }
}

export function marker(
  kind: ActionPrompt['kind'],
  point: Vector3,
  radius = 0.05,
  id: string = kind,
): ActionPrompt {
  return { id, kind, point, radius }
}

// The driver is modelled in mm, its tip is local zero. Keep the wrist
// within a partial turn and relax between turns, even on reverse playback.
export function driverFrame(
  tool: Object3D,
  spin: number,
  weight: number,
  cue?: ActionPrompt,
  brace?: Grip,
  approaching = true,
): HandFrame {
  const point = tool.localToWorld(new Vector3(0, 133, 0))
  const axis = new Vector3(0, 1, 0).transformDirection(tool.matrixWorld)
  const twist = Math.sin(spin) * 0.61
  const lead = grip(point, 'driver', weight, 1, axis, twist, 'lead', contactPhase(weight, approaching))
  return { tool, grips: brace ? [lead, brace] : [lead], marker: cue }
}

export type DriverPose = { point: Vector3; rotation: Quaternion }

export function manualAction(
  moveDoor: (position: number) => void,
  doorPoint: () => Vector3,
  invalidate: () => void,
) {
  let openness = 0
  let sweep: {
    from: number; to: number; elapsed: number; duration: number; action: ReturnType<typeof doorMotion>
    initial: number; prepare: number; release: number
    complete?: () => void
  } | undefined
  let current: HandFrame | undefined
  let driverPose: DriverPose | undefined
  let prompt: ActionPrompt | undefined
  let onAccept: (() => void) | undefined
  let paused = () => false
  let borrowing: AbortController | undefined
  let borrowed = false
  let last: number | undefined

  // Leave enough time to raise a hanging forearm while the assisted
  // sash comes down. A narrow blend at the top forces a last-frame flip.
  const inReach = (p: number) => 1 - MathUtils.smoothstep(p, 0.4, 0.81)
  function grasp() {
    if (!sweep) return 0
    const { elapsed, prepare, duration, initial, release } = sweep
    if (elapsed < prepare) return MathUtils.lerp(initial, inReach(openness),
      MathUtils.smoothstep(elapsed, 0, prepare * 0.91))
    const rest = elapsed - prepare - duration
    const hold = duration ? inReach(openness) : initial
    return hold * (rest > 0 && release ? 1 - MathUtils.smoothstep(rest, 25, release) : 1)
  }
  // A replacement (skip, restore or cancellation) drops the old completion.
  // Projection-only updates never supply a callback.
  function setDoor(open: boolean, animate = false, complete?: () => void) {
    const end = Number(open)
    const range = Math.abs(end - openness)
    const initial = grasp()
    if (!animate || (range < 0.00001 && !initial)) {
      openness = end
      sweep = undefined
      moveDoor(end)
      complete?.()
    } else {
      // The lift assist carries the upper arc. At the bottom, wait for
      // both hands before lifting, and for the sill before letting go.
      const prepare = range ? Math.max(0, inReach(openness) - initial) * 360 : 0
      const action = doorMotion(openness,end)
      const duration = action.duration
      sweep = { action, from: openness, to: end, elapsed: 0, duration, initial, prepare, release: open ? 0 : 340, complete }
      last = undefined
    }
    invalidate()
  }
  function tick(now: number, paused: boolean) {
    if (!sweep) return
    if (!paused) {
      sweep.elapsed += last === undefined ? 0 : MathUtils.clamp(now - last, 0, 120)
      const moving = sweep.elapsed - sweep.prepare
      openness = sweep.action.sample(moving)
      const done = moving >= sweep.duration + sweep.release
      const complete = done ? sweep.complete : undefined
      if (done) {
        openness = sweep.to
        sweep = undefined
      }
      moveDoor(openness)
      complete?.()
      invalidate()
    }
    last = now
  }

  function hit(nx: number, ny: number, camera: PerspectiveCamera) {
    if (sweep || borrowing) return false
    const target = prompt ?? marker(openness > 0.5 ? 'close' : 'open', doorPoint(), 0.055)
    camera.updateMatrixWorld()
    const screen = target.point.clone().project(camera)
    if (screen.z > 1 || screen.z < -1) return false
    const depth = -target.point.clone().applyMatrix4(camera.matrixWorldInverse).z
    if (depth <= 0) return false
    const limit = MathUtils.clamp(
      (target.radius * camera.projectionMatrix.elements[5]) / depth,
      0.064,
      0.24,
    )
    return Math.hypot((nx - screen.x) * camera.aspect, ny - screen.y) <= limit
  }
  function clear() {
    prompt = onAccept = undefined
    current = driverPose = undefined
  }
  function activate() {
    if (!prompt || !onAccept || paused()) return false
    const run = onAccept
    prompt = onAccept = undefined
    run()
    invalidate()
    return true
  }
  function present(frame?: HandFrame) {
    current = frame
    const driver = frame?.tool
    driverPose = driver?.visible
      ? {
          point: driver.getWorldPosition(new Vector3()),
          rotation: driver.getWorldQuaternion(new Quaternion()),
        }
      : undefined
    if (driver && borrowed) driver.visible = false
  }

  function abortBorrow() {
    const control = borrowing
    borrowing = undefined
    control?.abort()
  }
  function releaseTool() {
    abortBorrow()
    if (!borrowed) return
    borrowed = false
    api.release?.()
  }
  function transferTool(take: boolean, resume: () => void) {
    const transfer = take ? api.borrow : api.park
    if (!transfer || borrowed === take || borrowing) return false
    const control = (borrowing = new AbortController())
    void Promise.resolve()
      .then(() => (control.signal.aborted ? undefined : transfer(control.signal)))
      .then(() => {
        if (control === borrowing) borrowed = take
      })
      .catch(() => {
        // A missing prop must never deadlock the device. Its normal preview
        // still contains a driver so the user can continue this installation.
        if (!take && control === borrowing) {
          borrowed = false
          api.release?.()
        }
      })
      .finally(() => {
        if (control !== borrowing) return
        borrowing = undefined
        resume()
        invalidate()
      })
    return true
  }

  const api = {
    get openness() {
      return openness
    },
    get opening() {
      return sweep?.to === 1
    },
    approachingDoor: undefined as undefined | (() => boolean),
    get busy(): boolean {
      return !!sweep || !!api.approachingDoor?.()
    },
    get grips(): readonly Grip[] {
      if (sweep) {
        // The mesh origin is in the thin sash. A curled glove bears
        // against its outer lip, with the grip centre outside the fascia.
        const p = doorPoint().clone()
        p.z += 0.036 * (1 - MathUtils.smoothstep(openness, 0.01, 0.14))
        // The assisted top sweep rises above the operator's reach. Use
        // hinge position so closing or reversing picks up at the same point.
        const k = grasp()
        const approaching = sweep.elapsed < sweep.prepare ||
          (sweep.to === 0 && sweep.elapsed < sweep.prepare + sweep.duration)
        return ([-1, 1] as const).map((side) =>
          grip(
            p.clone().add(new Vector3(side * 0.094, 0, 0)), 'handle', k, side, new Vector3(1, 0, 0),
            0, side === 1 ? 'lead' : 'brace', contactPhase(k, approaching),
          ),
        )
      }
      return current?.grips ?? []
    },
    get prompt() {
      return prompt
    },
    get driverPose() {
      return driverPose
    },
    get borrowing() {
      return !!borrowing
    },
    get borrowed() {
      return borrowed
    },
    borrow: undefined as undefined | ((signal: AbortSignal) => Promise<void>),
    park: undefined as undefined | ((signal: AbortSignal) => Promise<void>),
    release: undefined as undefined | (() => void),
    borrowTool: (resume: () => void) => transferTool(true, resume),
    parkTool: (resume: () => void) => transferTool(false, resume),
    abortBorrow,
    releaseTool,
    doorPoint,
    setDoor,
    previewDoor(value:number) {
      if (sweep) throw new Error('Manual door already moving')
      openness = MathUtils.clamp(value,0,1)
      moveDoor(openness)
    },
    tick,
    hit,
    activate,
    present,
    clear,
    ask(next: ActionPrompt, confirmed: () => void, isPaused = () => false) {
      paused = isPaused
      prompt = next
      onAccept = confirmed
      invalidate()
    },
  }
  return api
}

export type ManualAction = ReturnType<typeof manualAction>
