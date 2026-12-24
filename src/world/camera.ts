import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { operatorInput, operatorRoute } from './operator.ts'

export const views = ['整机', '舱门', '甲板', '触摸屏'] as const
export const benchCamera = views.length
export const frontCamera = benchCamera + 1
type Position = [number, number, number]
type Environment = 'show' | 'lab'
type Pose = { focus: Position; delta: Position }
type Bookmark = Pose & { index: number; freeLook: boolean }
const floor = -1.053
const { clamp } = T.MathUtils
const poses: { focus: Position; delta: Position; portrait: number }[] = [
  { focus: [0.232, 0.225, -0.207], delta: [-1.06, 0.685, 2.22], portrait: 0.962 },
  { focus: [0.244, 0.39, -0.04], delta: [-0.51, 0.137, 1.22], portrait: 1.36 },
  { focus: [0.229, 0.002, -0.212], delta: [0.06, 0.521, 0.77], portrait: 1.59 },
  { focus: [0.5435, 0.339, 0.097], delta: [0.006, 0.008, 0.308], portrait: 1.25 },
  { focus: [0.232, -0.153, -0.372], delta: [0, 3.94, 0.315], portrait: 2.55 },
  { focus: [0.236, -0.228, -0.155], delta: [1.222, 1.062, 2.65], portrait: 1.04 },
]

// Composition depends on the product area rather than individual parts.
function hopperPose(z:number): Pose & {index:number} {
  return {index:0,focus:[0.766,0.37,z],delta:[1.60,0.16,0.37]}
}
const productViews: Record<'tools'|'deck'|'roof'|'summary'|'hopperA'|'hopperB'|'hopperC'|'hopperD', Pose & { index:number }> = {
  hopperA:hopperPose(-0.364), hopperB:hopperPose(-0.257),
  hopperC:hopperPose(-0.150), hopperD:hopperPose(-0.043),
  tools: {index:1,focus:[0.232,0.24,-0.15],delta:[-0.18,0.12,1.42]},
  deck: {index:2,focus:[0.229,0.044,-0.204],delta:[0.04,0.53,0.89]},
  roof: {index:0,focus:[0.238,0.448,-0.209],delta:[-0.64,0.87,1.61]},
  summary: {index:0,focus:[0.245,0.236,-0.207],delta:[-0.64,0.48,2.02]},
}
export type ProductView = keyof typeof productViews

// Fixed throughout walks, reading and installation. Only portrait
// framing depends on the viewport, never on distance or task.
export function operatorZoom(aspect: number) {
  return 0.64 * Math.min(1, aspect / 0.94)
}

// Round the short bends where a person steps up to the bench. The route
// includes clearance from the island and stool.
function eyePath(from: T.Vector3, to: T.Vector3, drawer?: Parameters<typeof operatorRoute>[2]) {
  const points = operatorRoute(from, to, drawer)
  const path = new T.CurvePath<T.Vector3>()
  let start = from
  for (let i = 1; i < points.length - 1; i++) {
    const turn = points[i],
      end = points[i + 1]
    const back = turn.distanceTo(start),
      ahead = turn.distanceTo(end)
    const radius = Math.min(0.1, back / 2, ahead / 2)
    if (!radius) continue
    const entry = turn.clone().lerp(start, radius / back)
    const exit = turn.clone().lerp(end, radius / ahead)
    path.add(new T.LineCurve3(start, entry))
    const bend = new T.QuadraticBezierCurve3(entry, turn, exit)
    // CurvePath uses a sampled arc-length table to pace each short bend.
    // A denser table keeps adjacent steps uniform through the corners.
    bend.arcLengthDivisions = 1024
    path.add(bend)
    start = exit
  }
  path.add(new T.LineCurve3(start, to))
  return path
}

// Integrate smoothstep velocity for the start and stop. Each ramp travels
// half as far as cruising for the same time. Distance and yaw/pitch share
// progress, so neither can exceed its limit even on short turns.
function travelRatio(elapsed: number, duration: number, ramp: number) {
  if (!ramp) {
    const u = elapsed / duration
    return u * u * (3 - 2 * u)
  }
  const nearestEnd = Math.min(elapsed, duration - elapsed)
  const budget = duration - ramp
  if (nearestEnd >= ramp) return (elapsed - ramp / 2) / budget
  const u = nearestEnd / ramp
  const edge = (ramp * u ** 3 * (1 - u / 2)) / budget
  return elapsed < duration / 2 ? edge : 1 - edge
}

const speed = (percent: number) => clamp(Number.isFinite(percent) ? percent : 100, 50, 150) / 100

// OrbitControls' native damping is applied once per update, including each
// pointer event. Use it to resolve the user's bounded destination, then
// approach that pose by elapsed time on actual frames. This also damps zoom.
class GalleryControls extends OrbitControls<T.PerspectiveCamera> {
  dampingMs = 85
  private gesture = false
  private at: number | null = null
  private readonly goalEye = new T.Vector3()
  private readonly goalTarget = new T.Vector3()
  private readonly eye = new T.Vector3()
  private readonly point = new T.Vector3()
  private readonly a = new T.Spherical()
  private readonly b = new T.Spherical()
  private readonly reduce = matchMedia('(prefers-reduced-motion: reduce)')

  private readonly redraw: () => void
  constructor(camera: T.PerspectiveCamera, canvas: HTMLCanvasElement, redraw: () => void) {
    super(camera, canvas)
    this.redraw = redraw
    // A new drag takes the current visible pose. Consecutive wheel notches
    // accumulate their full input even between two animation frames.
    canvas.addEventListener(
      'pointerdown',
      () => {
        this.at = null
      },
      true,
    )
    this.addEventListener('start', () => {
      this.gesture = true
    })
    this.addEventListener('end', () => {
      this.gesture = false
    })
  }
  get moving() {
    return this.at !== null
  }
  cancel() {
    this.at = null
    this.gesture = false
  }
  override update(delta?: number | null) {
    // Programmatic camera moves and workbench tools always arrive directly.
    if (this.gesture && this.reduce.matches) this.at = null
    if (!this.gesture || !this.enabled || !this.enableZoom || !this.dampingMs || this.reduce.matches)
      return super.update(delta)
    const camera = this.object
    this.eye.copy(camera.position)
    this.point.copy(this.target)
    if (this.moving) {
      camera.position.copy(this.goalEye)
      this.target.copy(this.goalTarget)
    }
    const changed = super.update(delta)
    this.goalEye.copy(camera.position)
    this.goalTarget.copy(this.target)
    camera.position.copy(this.eye)
    this.target.copy(this.point)
    camera.lookAt(this.target)
    this.at ??= performance.now()
    this.redraw()
    return changed
  }
  coast(t: number) {
    if (this.at === null) return false
    const dt = Math.max(0, t - this.at)
    this.at = Math.max(this.at, t)
    const f = this.reduce.matches ? 1 : -Math.expm1(-dt / this.dampingMs)
    const eye = this.object.position
    const a = this.a.setFromVector3(this.eye.subVectors(eye, this.target))
    const b = this.b.setFromVector3(this.point.subVectors(this.goalEye, this.goalTarget))
    const tolerance = (0.00005 * b.radius) ** 2
    if (
      f === 1 ||
      (eye.distanceToSquared(this.goalEye) < tolerance &&
        this.target.distanceToSquared(this.goalTarget) < tolerance)
    ) {
      eye.copy(this.goalEye)
      this.target.copy(this.goalTarget)
      this.at = null
    } else {
      // Rotate on the sphere through the nearest equivalent angle.
      const tau = Math.PI * 2
      b.theta += Math.round((a.theta - b.theta) / tau) * tau
      this.target.lerp(this.goalTarget, f)
      const mix = (x: number, y: number) => T.MathUtils.lerp(x, y, f)
      eye
        .setFromSphericalCoords(mix(a.radius, b.radius), mix(a.phi, b.phi), mix(a.theta, b.theta))
        .add(this.target)
    }
    this.object.lookAt(this.target)
    this.dispatchEvent({ type: 'change' })
    return this.moving
  }
}

export function viewController(
  camera: T.PerspectiveCamera,
  canvas: HTMLCanvasElement,
  invalidate: () => void,
  tallDeck: () => boolean,
) {
  const controls = new GalleryControls(camera, canvas, invalidate)
  controls.minDistance = 0.105
  controls.maxDistance = 3.15
  controls.maxPolarAngle = Math.PI * 0.493
  controls.minPolarAngle = 0.075
  controls.enableDamping = false
  controls.rotateSpeed = 0.61
  controls.zoomSpeed = 0.77
  controls.panSpeed = 0.6
  let rotate = 1,
    zoom = 1
  let mode: Environment = 'show'
  const bookmarks: Partial<Record<Environment, Bookmark>> = {}
  let beforeScreen: Bookmark | undefined
  let beforeTool: Bookmark | undefined
  let entered = false,
    freeLook = false,
    locked = false,
    aiming = true
  let height = floor + 1.57,
    bob = true,
    aspect = camera.aspect
  let index = 0,
    tween: {
      suspended?: boolean
      start: number
      duration: number
      elapsed: number
      ramp: number
      path?: T.CurvePath<T.Vector3>
      still?: T.Vector3
      zoom: number
      targetZoom: number
      from: T.Vector3
      to: T.Vector3
      a: T.Spherical
      b: T.Spherical
    } | null = null
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const firstPerson = () => mode === 'lab' && index < benchCamera
  let obstruction: Parameters<typeof operatorInput>[9]
  const operator = operatorInput(
    canvas,
    camera,
    controls.target,
    () => firstPerson() && !locked && aiming,
    () => {
      freeLook = true
      index = -1
      tween = null
      fit(aspect, false)
      controls.dispatchEvent({ type: 'start' })
    },
    () => controls.dispatchEvent({ type: 'change' }),
    invalidate,
    () => height,
    () => bob && !reduced.matches,
    () => obstruction?.(),
  )
  controls.addEventListener('change', invalidate)
  controls.addEventListener('start', () => {
    tween = null
  })

  function orbit(dampingMs = 85, rotationPercent = 100, zoomPercent = 100) {
    const damping = clamp(Number.isFinite(dampingMs) ? dampingMs : 85, 0, 180)
    const turn = speed(rotationPercent),
      dolly = speed(zoomPercent)
    if (damping === controls.dampingMs && rotate === turn && zoom === dolly) return
    controls.cancel()
    controls.dampingMs = damping
    rotate = turn
    zoom = dolly
    inputPolicy()
  }
  function inputPolicy() {
    controls.rotateSpeed = 0.61 * (mode === 'show' ? rotate : 1)
    controls.zoomSpeed = 0.77 * (mode === 'show' ? zoom : 1)
    controls.enabled = !locked && !firstPerson()
    controls.enableZoom = !locked && mode === 'show'
  }
  // UI focus can borrow the captured mouse without releasing pointer lock.
  // Only gate free movement. Scripted positioning and installation locks are independent.
  function aimEnabled(enabled: boolean) {
    if (aiming === enabled) return
    aiming = enabled
    operator.halt()
  }
  function lock(active: boolean) {
    if (locked === active) return
    operator.halt()
    controls.cancel()
    locked = active
    if (active) tween = null
    inputPolicy()
  }
  function roaming(cm: number, sway: boolean, lookPercent = 100, walkPercent = 100) {
    operator.sensitivity(speed(lookPercent), speed(walkPercent))
    const next = floor + clamp(Number.isFinite(cm) ? cm : 157, 140, 185) / 100
    if (height === next && bob === sway) return
    operator.halt()
    bob = sway
    if (next === height) return
    height = next
    for (const saved of [bookmarks.lab, beforeScreen, beforeTool]) {
      if (!saved || saved.index >= benchCamera) continue
      if (saved.freeLook) saved.focus[1] = height - saved.delta[1]
      else saved.delta[1] = height - saved.focus[1]
    }
    if (!firstPerson()) return
    // Keep a hand-aimed heading, or keep looking at the authored target.
    if (freeLook && !tween) controls.target.y += height - camera.position.y
    camera.position.y = height
    camera.lookAt(controls.target)
    if (tween) {
      const delta = new T.Vector3().setFromSpherical(tween.b)
      const target = tween.to.clone()
      if (freeLook) target.y = height - delta.y
      travel(index, { focus: target.toArray(), delta: delta.toArray() }, false, freeLook)
    }
    controls.dispatchEvent({ type: 'change' })
  }
  function capture(id: number): Bookmark {
    return {
      index: id,
      freeLook,
      focus: controls.target.toArray(),
      delta: camera.position.clone().sub(controls.target).toArray(),
    }
  }
  function enter(next: Environment, currentIndex: number, firstIndex = 0) {
    if (entered && next === mode) return currentIndex
    operator.halt()
    if (entered) {
      if (tween) animate(Infinity)
      bookmarks[mode] = capture(currentIndex)
    }
    entered = false
    mode = next
    index = -1
    freeLook = false
    const saved = bookmarks[next]
    if (saved) travel(saved.index, saved, true, saved.freeLook)
    else set(firstIndex, true)
    entered = true
    return index
  }
  function returnToOperator(instant = false) {
    if (mode !== 'lab' || locked) return index
    const saved = beforeScreen
    beforeScreen = undefined
    if (saved) travel(saved.index, saved, instant, saved.freeLook)
    else set(0, instant)
    return index
  }
  function front(): Bookmark {
    return { index: 0, freeLook: false, focus: [0.232, 0.26, -0.13], delta: [-0.04, height - 0.26, 1.45] }
  }
  // The overhead and front observation tools have no physical position
  // on the floor. Start the next walk at the last actual operator pose.
  function resumeFromTool() {
    if (mode !== 'lab' || firstPerson()) return
    const pose = beforeTool ?? front()
    controls.target.fromArray(pose.focus)
    camera.position.fromArray(pose.delta).add(controls.target).setY(height)
    camera.lookAt(controls.target)
    camera.zoom = operatorZoom(aspect)
    camera.updateProjectionMatrix()
    index = pose.index
    freeLook = pose.freeLook
  }
  function distanceTo(eye: T.Vector3) {
    const pose = mode === 'lab' && !firstPerson() ? (beforeTool ?? front()) : undefined
    const start = pose
      ? new T.Vector3(...pose.focus).add(new T.Vector3(...pose.delta))
      : camera.position.clone()
    start.y = height
    const end = eye.clone().setY(height)
    if (start.distanceToSquared(end) < 1e-12) return 0
    return eyePath(start, end, obstruction?.()).getLength()
  }
  function standAt(eye: T.Vector3, target: T.Vector3, instant = false, which = -1) {
    operator.halt()
    if (which < benchCamera) resumeFromTool()
    if (which === 3 && entered && firstPerson() && index !== 3 && !locked) beforeScreen = capture(index)
    travel(which, { focus: target.toArray(), delta: eye.clone().sub(target).toArray() }, instant)
  }
  function set(which: number, instant = false) {
    if (locked) return
    if (mode === 'lab' && which < benchCamera) {
      switch (which) {
        case 0:
          travel(0, front(), instant)
          return
        case 1:
          travel(1, { focus: [0.232, 0.335, -0.04], delta: [-0.12, height - 0.335, 0.96] }, instant)
          return
        case 2:
          travel(2, { focus: [0.232, 0.048, -0.16], delta: [0, height - 0.048, 0.79] }, instant)
          return
        case 3:
          standAt(
            new T.Vector3(0.543528, height, aspect < 0.94 ? 0.325 : 0.36),
            new T.Vector3(0.543528, 0.345005, 0.096837),
            instant,
            3,
          )
          return
      }
    }
    travel(
      which,
      which === 2 && tallDeck()
        ? { focus: [0.218, 0.067, -0.216], delta: [0.025, 0.52, 0.81] }
        : poses[which],
      instant,
    )
  }
  function inspect(focus: T.Vector3, delta: T.Vector3, instant = false) {
    travel(-1, { focus: focus.toArray(), delta: delta.toArray() }, instant)
  }
  function travel(which: number, p: Pose, instant: boolean, manual = false) {
    operator.halt()
    controls.cancel()
    const walking = mode === 'lab' && which < benchCamera
    if (walking) resumeFromTool()
    else if (entered && firstPerson()) beforeTool = capture(index)
    index = which
    freeLook = manual
    inputPolicy()
    const from = controls.target.clone()
    const to = new T.Vector3(...p.focus)
    const a = new T.Spherical().setFromVector3(camera.position.clone().sub(from))
    const delta = new T.Vector3(...p.delta)
    if (walking) delta.y = height - to.y
    const b = new T.Spherical().setFromVector3(delta)
    a.theta += Math.round((b.theta - a.theta) / (Math.PI * 2)) * Math.PI * 2
    controls.maxDistance = Math.max(a.radius, index === benchCamera ? 4.02 : 3.15)
    let duration = 580,
      ramp = 0
    let path: T.CurvePath<T.Vector3> | undefined
    let still: T.Vector3 | undefined
    if (walking && !instant) {
      const end = delta.add(to).setY(height)
      if (end.distanceToSquared(camera.position) > 1e-12)
        path = eyePath(camera.position.clone(), end, obstruction?.())
      else still = camera.position.clone()
      const turn = Math.hypot(a.theta - b.theta, a.phi - b.phi)
      // Leave 0.01% margin for the sampled distance-to-parameter lookup
      // on bends. Straight routes have an exact length.
      const distance = path ? path.getLength() * (path.curves.length > 1 ? 1.0001 : 1) : 0
      const minimum = operator.minimumTravelMs(distance, turn)
      if (minimum < 1e-6) instant = true
      const budget = Math.max(90, minimum)
      ramp = Math.min(180, budget)
      duration = budget + ramp
    }
    tween = {
      start: performance.now(),
      elapsed: 0,
      ramp,
      duration,
      path,
      still,
      zoom: camera.zoom,
      targetZoom: camera.zoom,
      from,
      to,
      a,
      b,
    }
    fit(aspect, mode === 'show')
    if (instant || reduced.matches) animate(Infinity)
    invalidate()
  }
  function animate(t: number, paused = false) {
    if (!tween) return controls.moving ? controls.coast(t) : operator.animate(t)
    if (paused) {
      tween.suspended = true
      return false
    }
    if (tween.suspended && Number.isFinite(t)) {
      tween.start = t - tween.elapsed
      tween.suspended = false
    }
    const { start, duration, ramp, path, from, to, a, b } = tween
    const elapsed = clamp(t - start, tween.elapsed, duration)
    tween.elapsed = elapsed
    const v = travelRatio(elapsed, duration, ramp)
    const lerp = (a: number, b: number) => T.MathUtils.lerp(a, b, v)
    camera.position.setFromSphericalCoords(
      lerp(a.radius, b.radius),
      lerp(a.phi, b.phi),
      lerp(a.theta, b.theta),
    )
    if (path) controls.target.copy(path.getPoint(v)).sub(camera.position)
    else if (tween.still) controls.target.copy(tween.still).sub(camera.position)
    else controls.target.lerpVectors(from, to, v)
    camera.position.add(controls.target)
    if (firstPerson()) camera.position.y = height
    if (tween.zoom !== tween.targetZoom) {
      camera.zoom = lerp(tween.zoom, tween.targetZoom)
      camera.updateProjectionMatrix()
    }
    if (controls.enabled) controls.update()
    else {
      camera.lookAt(controls.target)
      controls.dispatchEvent({ type: 'change' })
    }
    if (elapsed === duration) {
      controls.maxDistance = index === benchCamera ? 4.02 : 3.15
      tween = null
    }
    return elapsed < duration
  }
  function fit(widthRatio: number, showroom: boolean, heightFraction = 1) {
    aspect = widthRatio
    let framing = poses[index]?.portrait ?? 1.15
    let lens = 1,
      available = 1
    if (index === benchCamera || index === frontCamera) {
      if (index === benchCamera && showroom) framing = 1.33
      lens = index === frontCamera ? 0.62 : showroom ? 1.21 : 1.4
      available = clamp((1 - 192 / canvas.clientHeight) / 0.78, 0.52, 1)
    }
    const zoom = firstPerson() ? operatorZoom(aspect) : heightFraction * lens * Math.min(available, aspect / framing)
    if (tween) tween.targetZoom = zoom
    else camera.zoom = zoom
    camera.updateProjectionMatrix()
  }
  return {
    controls,
    bookmark() {
      const saved=capture(index)
      const tool=beforeTool,glass=beforeScreen
      return ()=>{
        travel(saved.index,saved,true,saved.freeLook)
        beforeTool=tool
        beforeScreen=glass
        return saved.index
      }
    },
    enter,
    returnToOperator,
    standAt,
    setClearance(fn: typeof obstruction) {
      obstruction = fn
    },
    distanceTo,
    get eyeHeight() {
      return height
    },
    aimEnabled,
    lock,
    roaming,
    orbit,
    get fast() {
      return operator.fast
    },
    walk: operator.walk,
    stick: operator.stick,
    halt: operator.stopWalking,
    cancelGuide() {
      if (locked) tween = null
      operator.stopWalking()
    },
    productPose(area:ProductView, returning = false) {
      if (mode !== 'show' || !locked) return
      const pose = productViews[area]
      travel(pose.index, pose, false)
      if (returning && tween) tween.duration = 360
    },
    // Borrow the locked pose for a drag. Keep its target, lens and radius,
    // so a temporary look can never leave the instrument behind.
    productDrag() {
      if (mode !== 'show' || !locked || tween) return
      const start = new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target))
      const sensitivity = 2.2 / Math.max(240,Math.min(canvas.clientWidth,canvas.clientHeight))
      return (dx:number,dy:number) => {
        if (!locked || mode !== 'show' || tween) return
        const yaw = start.theta - clamp(dx*sensitivity,-0.85,0.85)
        const phi = clamp(start.phi - clamp(dy*sensitivity,-0.38,0.38),0.28,Math.PI/2-0.025)
        camera.position.setFromSphericalCoords(start.radius,phi,yaw).add(controls.target)
        camera.lookAt(controls.target)
        controls.dispatchEvent({ type:'change' })
      }
    },
    inspect,
    set,
    animate,
    fit,
    get index() {
      return index
    },
    get locked() {
      return locked
    },
    get travelMs() {
      if (!tween) return 0
      if (tween.suspended) return tween.duration - tween.elapsed
      return Math.max(0, tween.duration - Math.max(tween.elapsed, performance.now() - tween.start))
    },
    get transitioning() {
      return (!!tween && !tween.suspended) || controls.moving
    },
  }
}
