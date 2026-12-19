import { MathUtils, Spherical, Vector3, type PerspectiveCamera, type WebGLRenderer } from 'three'
import type { ReplayPresentation, PresentationFrame } from '../flex/playback/observers.ts'
import type { viewController } from './camera.ts'
import { replayLabel, describeLabel } from './replayLabel.ts'

export type DirectorMode = 'free' | 'robot' | 'deck' | 'pipette' | 'gripper' | 'target' | 'auto'
type Host = {
  port: ReplayPresentation
  view: Pick<ReturnType<typeof viewController>, 'bookmark' | 'halt' | 'controls'>
  canvas: Pick<HTMLCanvasElement, 'clientWidth' | 'clientHeight'>
  camera: PerspectiveCamera
  invalidate(): void
  changed(): void
  diagnostics(): boolean
  name?(part: string): string
  toWorld?(local: Vector3): Vector3
}
type Target = { id: string; point: Vector3; well?: string }
type Pose = { eye: Vector3; focus: Vector3; zoom: number }
type Transition = { from: Pose; start?: number }
const center = new Vector3(.232, .225, -.207)
const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

// The viewing clock is independent of recording time. In particular, a backwards
// seek while paused must still finish a pending shot change in forward wall time.
function blend(from: Pose, to: Pose, fraction: number, around: Vector3): Pose {
  const eye = from.eye.clone().lerp(to.eye, fraction)
  // Travel around the cabinet when entering from the back or either side.
  const a = new Spherical().setFromVector3(from.eye.clone().sub(around))
  const b = new Spherical().setFromVector3(to.eye.clone().sub(around))
  const angle = Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta))
  if (Math.abs(angle) > Math.PI / 3) {
    eye.setFromSphericalCoords(MathUtils.lerp(a.radius, b.radius, fraction),
      MathUtils.lerp(a.phi, b.phi, fraction), a.theta + angle * fraction).add(around)
  }
  // Interpolate the direction independently. The operator can be facing away
  // from the cabinet, when interpolating look-at points could flip the view.
  const u = new Spherical().setFromVector3(from.eye.clone().sub(from.focus))
  const v = new Spherical().setFromVector3(to.eye.clone().sub(to.focus))
  const turn = Math.atan2(Math.sin(v.theta - u.theta), Math.cos(v.theta - u.theta))
  const focus = eye.clone().sub(new Vector3().setFromSphericalCoords(
    MathUtils.lerp(u.radius, v.radius, fraction), MathUtils.lerp(u.phi, v.phi, fraction), u.theta + turn * fraction))
  return { eye, focus, zoom: MathUtils.lerp(from.zoom, to.zoom, fraction) }
}
function settled(a: Pose, b: Pose) {
  return a.eye.distanceToSquared(b.eye) < 1e-10 && a.focus.distanceToSquared(b.focus) < 1e-10 &&
    Math.abs(a.zoom - b.zoom) < 1e-5
}

/** Borrow the render camera only. Neither the operator's view index and walking
 * constraints nor the recording's time and attachments belong to this observer. */
export function replayDirector(host: Host) {
  const { camera, view, port, canvas } = host
  let mode: DirectorMode = 'free', info = false, highlight = false, fallback = false
  let frame: PresentationFrame | undefined, target: Target | undefined
  let label: ReturnType<typeof replayLabel> | undefined
  let marked: string | undefined, disposed = false
  let saved: { pose: Pose; restore: () => number } | undefined
  let transition: Transition | undefined, previous = 0
  const current = (): Pose => ({ eye: camera.position.clone(), focus: view.controls.target.clone(), zoom: camera.zoom })
  const world = (p: Vector3) => host.toWorld?.(p) ?? p

  function available(which: DirectorMode) {
    if (disposed) return false
    if (which === 'free') return true
    const q = frame?.query
    if (!q) return false
    if (which === 'pipette') return !!(q.getHardwareId('left') || q.getHardwareId('right'))
    if (which === 'gripper') return !!q.getHardwareId('extension')
    return true
  }
  function mark(id?: string) {
    if (marked === id) return
    // Remember the request even when a projected mesh is unavailable. Each
    // highlight attempt invalidates a frame, so retrying at rest would loop.
    marked = id
    port.highlight(id)
  }
  function release() {
    transition = undefined
    fallback = false
    mode = 'free'
    if (!saved) return
    const { restore } = saved
    saved = undefined
    restore()
    host.changed()
    host.invalidate()
  }
  function clear() {
    frame = target = undefined
    info = highlight = false
    mark()
    label?.hide()
    release()
  }
  const detach = port.observe(next => {
    if (next.reason === 'exit' || next.reason === 'error') clear()
    else frame = next
  })

  function choose(next: DirectorMode) {
    if (disposed || !frame || next === mode) return
    if (!saved) {
      view.halt()
      saved = { pose: current(), restore: view.bookmark() }
    }
    mode = next
    transition = { from: current() }
    host.changed()
    host.invalidate()
  }

  function shot(focus: Vector3, delta: Vector3, framing: number): Pose {
    const height = Math.max(1, canvas.clientHeight)
    const vertical = MathUtils.clamp((1 - 158 / height) / .8, .58, 1)
    const zoom = Math.min(vertical, camera.aspect / framing)
    return { eye: focus.clone().add(delta), focus, zoom }
  }
  function overview(deck: boolean, tall: boolean): Pose {
    if (!deck) return shot(world(center.clone()), new Vector3(-1.06, .685, 2.22), .962)
    return tall
      ? shot(world(new Vector3(.218, .067, -.216)), new Vector3(.025, .52, .81), 1.59)
      : shot(world(new Vector3(.229, .002, -.212)), new Vector3(.06, .521, .77), 1.59)
  }
  function follow(f: PresentationFrame, t: number) {
    const { query, action, timeMs } = f
    const left = query.getHardwareId('left'), right = query.getHardwareId('right')
    const gripper = query.getHardwareId('extension')
    const pipette = action.actor && action.actor === right ? right : left ?? right
    let space: ReturnType<typeof query.spaceAt> | undefined
    const spatial = () => space ??= query.spaceAt(timeMs)
    function locate(id?: string): Target | undefined {
      if (!id) return
      const well = id === action.subject ? action.well : undefined
      if (id === gripper || id === left || id === right) {
        const tree = spatial()
        const a = tree.getAnchor(id, id === gripper ? 'jawCenter' : 'A1')
        if (a) {
          const b = id === gripper ? a : tree.getAnchor(id, 'H12') ?? tree.getAnchor(id, 'H1') ?? a
          // Recorded anchors are Flex millimetres, unlike already projected objects.
          const point = world(new Vector3((a[0]+b[0])/2000, (a[2]+b[2])/2000, -(a[1]+b[1])/2000))
          return { id, point }
        }
      }
      const opening = well ? port.locate(id, well) : undefined
      const p = opening ?? port.locate(id)
      if (p) return { id, point: new Vector3(p.x, p.y, p.z), well: opening ? well : undefined }
    }

    // An explicit tracking shot stays on that instrument even when another
    // object acts. Auto follows the actor on travel and the recorded subject
    // at contact. All choices derive from the sampled frame, never prior seeks.
    const travelling = /^(approach|xy|direct|lift|withdraw|retract|rise|up)$/.test(f.phase?.kind ?? '')
    const primary = mode === 'pipette' ? pipette : mode === 'gripper' ? gripper :
      mode === 'auto' && travelling ? action.actor ?? action.subject : action.subject
    target = locate(primary)
    if (!target && mode === 'auto' && primary !== action.subject) target = locate(action.subject)
    if (!target && mode !== 'pipette' && mode !== 'gripper' && primary !== action.actor) target = locate(action.actor)

    if (saved) animate(t, f)
    mark(highlight ? target?.id : undefined)
    if (info && target) {
      label ??= replayLabel()
      const content = describeLabel(f, target, spatial().getInstance(target.id), host.diagnostics(), host.name)
      label.show(camera, canvas, target.point, content)
    } else label?.hide()
  }

  function destination(f: PresentationFrame): Pose {
    const track = mode !== 'free' && mode !== 'robot' && mode !== 'deck'
    const missing = track && !target
    if (missing !== fallback) { fallback = missing; host.changed() }
    if (mode === 'free') return saved!.pose
    if (!track || !target) return overview(mode !== 'robot', f.query.getHardwarePart('B1') === 'cycler')
    const focus = target.point.clone()
    const origin = world(new Vector3())
    const along = focus.x - origin.x - center.x
    // The display housing begins at x=.434, y=.267 and extends to z=.099
    // on the front window. Look through the pane to its left, including at
    // the parked rear-right anchor. Only the eye moves, never the subject.
    const right = MathUtils.smoothstep(along, .075, .31)
    const grip = mode === 'gripper', tool = mode === 'pipette'
    const offsetX = grip ? -.186 - along * .92 : tool ? -.14 - along * .84 : .045 - along * .88 - right * .22
    const rise = (grip ? .183 : tool ? .107 : .222) * (1 - .36 * right)
    const distance = Math.max(grip ? .628 : .52, origin.z + .29 - focus.z)
    return shot(focus, new Vector3(offsetX, rise, distance), grip ? 1.19 : tool ? 1.16 : 1.15)
  }
  function apply(pose: Pose) {
    camera.position.copy(pose.eye)
    view.controls.target.copy(pose.focus)
    camera.lookAt(pose.focus)
    if (camera.zoom !== pose.zoom) {
      camera.zoom = pose.zoom
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
    view.controls.dispatchEvent({ type: 'change' })
  }
  function animate(t: number, f: PresentationFrame) {
    const goal = destination(f)
    let next = goal
    if (!reduced()) {
      if (transition) {
        transition.start ??= t
        const fraction = MathUtils.smoothstep(t - transition.start, 0, 560)
        if (fraction < 1) next = blend(transition.from, goal, fraction, world(center.clone()))
      } else {
        const now = current()
        if (!settled(now, goal)) {
          const alpha = 1 - Math.exp(-MathUtils.clamp(t - previous, 1, 64) / 62)
          next = { eye: now.eye.lerp(goal.eye, alpha), focus: now.focus.lerp(goal.focus, alpha),
            zoom: MathUtils.lerp(now.zoom, goal.zoom, alpha) }
        }
      }
    }
    previous = t
    if (next === goal || settled(next, goal)) {
      transition = undefined
      if (mode === 'free') { release(); return }
      next = goal
    } else host.invalidate()
    if (!camera.position.equals(next.eye) || !view.controls.target.equals(next.focus) || camera.zoom !== next.zoom)
      apply(next)
  }
  function tick(t: number) {
    if (!frame || disposed) return
    if (!info && !highlight && (mode === 'free' || mode === 'robot' || mode === 'deck')) {
      target = undefined
      if (saved) animate(t, frame)
      return
    }
    follow(frame, t)
  }
  return Object.freeze({
    choose, available, tick, interrupt: release,
    render(renderer: WebGLRenderer) { label?.render(renderer) },
    get mode() { return mode }, get active() { return !!saved },
    get selected() { return target?.id }, get fallback() { return fallback },
    get info() { return info }, get highlight() { return highlight },
    get caption() { return label?.caption },
    setInfo(on: boolean) {
      if (disposed || info === on) return
      info = on
      if (!on) label?.hide()
      host.changed()
      host.invalidate()
    },
    setHighlight(on: boolean) {
      if (disposed || highlight === on) return
      highlight = on
      if (!on) mark()
      host.changed()
      host.invalidate()
    },
    dispose() {
      if (disposed) return
      disposed = true
      detach()
      clear()
      label?.dispose()
    },
  })
}
export type ReplayDirector = ReturnType<typeof replayDirector>
