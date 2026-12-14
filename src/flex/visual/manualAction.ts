import { MathUtils, Quaternion, Vector3, type Object3D, type PerspectiveCamera } from 'three'

export type Grip = {
  side: -1 | 1
  point: Vector3
  axis: Vector3
  style: 'pinch' | 'driver' | 'support' | 'handle' | 'plug'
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
}

export function grip(
  point: Vector3,
  style: Grip['style'],
  weight: number,
  side: -1 | 1 = 1,
  axis = new Vector3(0, 1, 0),
  twist = 0,
): Grip {
  return { point, style, side, axis, twist, weight: MathUtils.clamp(weight, 0, 1) }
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
export function driverFrame(tool: Object3D, spin: number, weight: number, cue?: ActionPrompt): HandFrame {
  const point = tool.localToWorld(new Vector3(0, 133, 0))
  const axis = new Vector3(0, 1, 0).transformDirection(tool.matrixWorld)
  const twist = Math.sin(spin) * 0.61
  return { tool, grips: [grip(point, 'driver', weight, 1, axis, twist)], marker: cue }
}

export type DriverPose = { point: Vector3; rotation: Quaternion }

export function manualAction(
  moveDoor: (position: number) => void,
  doorPoint: () => Vector3,
  invalidate: () => void,
) {
  let openness = 0
  let sweep: { from: number; to: number; elapsed: number; duration: number } | undefined
  let current: HandFrame | undefined
  let driverPose: DriverPose | undefined
  let prompt: ActionPrompt | undefined
  let onAccept: (() => void) | undefined
  let paused = () => false
  let borrowing: AbortController | undefined
  let borrowed = false
  let last: number | undefined

  function setDoor(open: boolean, animate = false) {
    const end = Number(open)
    const range = Math.abs(end - openness)
    if (!animate || range < 0.00001) {
      openness = end
      sweep = undefined
      moveDoor(end)
    } else {
      sweep = { from: openness, to: end, elapsed: 0, duration: Math.max(400, range * 1700) }
      last = undefined
    }
    invalidate()
  }
  function tick(now: number, paused: boolean) {
    if (!sweep) return
    if (!paused) {
      sweep.elapsed += last === undefined ? 0 : MathUtils.clamp(now - last, 0, 120)
      const fraction = MathUtils.clamp(sweep.elapsed / sweep.duration, 0, 1)
      openness = MathUtils.lerp(sweep.from, sweep.to, fraction)
      if (fraction === 1) {
        openness = sweep.to
        sweep = undefined
      }
      moveDoor(openness)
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
  function borrowTool(resume: () => void) {
    if (!api.borrow || borrowed) return false
    const control = (borrowing = new AbortController())
    void Promise.resolve()
      .then(() => (control.signal.aborted ? undefined : api.borrow?.(control.signal)))
      .then(() => {
        if (control === borrowing) borrowed = true
      })
      .catch(() => {
        // A missing prop must never deadlock the device. Its normal preview
        // still contains a driver so the user can continue this installation.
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
    get busy() {
      return !!sweep
    },
    get grips(): readonly Grip[] {
      if (sweep) {
        const t = sweep.elapsed / sweep.duration
        const p = doorPoint()
        const k = MathUtils.smoothstep(t, 0, 0.14) * (1 - MathUtils.smoothstep(t, 0.78, 1))
        return ([-1, 1] as const).map((side) =>
          grip(p.clone().add(new Vector3(side * 0.094, 0, 0)), 'handle', k, side, new Vector3(1, 0, 0)),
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
    borrow: undefined as undefined | ((signal: AbortSignal) => Promise<void>),
    release: undefined as undefined | (() => void),
    borrowTool,
    abortBorrow,
    releaseTool,
    doorPoint,
    setDoor,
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
