import { Euler, MathUtils, Vector3, type PerspectiveCamera } from 'three'
import { stepMetres } from './gait.ts'

// World metres. Keep head clearance from the window, columns and cupboards.
// The island spans X -1.568..2.032, Z -.974.. .10. The open front window
// reaches Z .299 and the optional external bin's front lip reaches Z .375.
const room = { left: -2.58, right: 2.89, back: -2.46, front: 2.12 }
const island = { left: -1.81, right: 2.28, back: -1.23, front: 0.4 }
const stool = { left: -2.16, right: -1.23, back: -3, front: -2.01 }
const obstacles = [island, stool]
const { clamp } = MathUtils

// Slide along a clear edge. Guided stations can approach the worktop
// more closely, but free walking stays in the aisle.
export type DrawerBounds = { left: number; right: number; front: number; back: number }
function elbowRoom(drawer: DrawerBounds) {
  return {
    left: drawer.left - 0.19,
    right: drawer.right + 0.19,
    back: drawer.back,
    front: drawer.front + 0.23,
  }
}
export function stepOnFloor(eye: Vector3, dx: number, dz: number, drawer?: DrawerBounds) {
  const walls = drawer ? [...obstacles, elbowRoom(drawer)] : obstacles
  let x = clamp(eye.x + dx, room.left, room.right)
  let z = clamp(eye.z + dz, room.back, room.front)
  for (const b of walls) {
    if (eye.z <= b.back || eye.z >= b.front) continue
    if (eye.x <= b.left) x = Math.min(x, b.left)
    if (eye.x >= b.right) x = Math.max(x, b.right)
  }
  for (const b of walls) {
    if (x <= b.left || x >= b.right) continue
    if (eye.z <= b.back) z = Math.min(z, b.back)
    if (eye.z >= b.front) z = Math.max(z, b.front)
  }
  eye.x = x
  eye.z = z
}

// Enter and leave close-up stations from the bench edge immediately
// opposite the port or display, keeping the operator at eye level.
function foot(eye: Vector3) {
  const p = eye.clone()
  stepOnFloor(p, 0, 0)
  if (p.x > island.left && p.x < island.right && p.z > island.back && p.z < island.front) p.z = island.front
  return p
}

// Use the same clearance for assisted walking and free movement.
// The open drawer protrudes from the front of the island. A route along
// that edge can pass it only on the aisle side, never behind the cabinet.
export function operatorRoute(from: Vector3, to: Vector3, drawer?: DrawerBounds) {
  const path = benchRoute(from, to)
  if (!drawer) return path
  const box = elbowRoom(drawer)
  const route = [from]
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    if (
      Math.min(a.z, b.z) < box.front &&
      Math.max(a.z, b.z) > box.back &&
      Math.min(a.x, b.x) < box.right &&
      Math.max(a.x, b.x) > box.left
    ) {
      const corner = (p: Vector3) => new Vector3(clamp(p.x, box.left, box.right), p.y, box.front)
      const near = corner(a),
        far = corner(b)
      if (a.z < box.front && !a.equals(near)) route.push(near)
      if (b.z < box.front && !b.equals(far) && !route[route.length - 1].equals(far)) route.push(far)
    }
    route.push(b)
  }
  return route
}
function benchRoute(from: Vector3, to: Vector3) {
  // Stay in the same aisle when both endpoints are on one clear side
  // of each obstacle. A short move behind the bench needs no front detour.
  if (
    obstacles.every(
      (b) =>
        Math.max(from.x, to.x) <= b.left ||
        Math.min(from.x, to.x) >= b.right ||
        Math.max(from.z, to.z) <= b.back ||
        Math.min(from.z, to.z) >= b.front,
    )
  )
    return [from, to]
  // Small shifts next to the same screen or socket need no step back.
  if (
    (from.z >= 0.3 && to.z >= 0.3 && from.x > 0.49 && to.x > 0.49) ||
    (from.z > -0.38 && to.z > -0.38 && ((from.x < -0.35 && to.x < -0.35) || (from.x > 0.78 && to.x > 0.78)))
  )
    return [from, to]
  const a = foot(from),
    b = foot(to)
  const walk = [from]
  if (!from.equals(a)) walk.push(a)
  // A screen shortcut may be requested from behind the island. Round
  // the nearer end and first step clear of the stool in the rear aisle.
  function approach(p: Vector3) {
    const corners: Vector3[] = []
    if (p.z < island.front) {
      const x = p.x < 0.232 ? island.left : island.right
      if (p.z < stool.front) corners.push(new Vector3(p.x, p.y, stool.front))
      if (p.z <= island.back) corners.push(new Vector3(x, p.y, island.back))
      corners.push(new Vector3(x, p.y, island.front))
    }
    return corners
  }
  walk.push(...approach(a), ...approach(b).reverse())
  if (!b.equals(to)) walk.push(b)
  walk.push(to)
  return walk
}

export function operatorInput(
  canvas: HTMLCanvasElement,
  camera: PerspectiveCamera,
  target: Vector3,
  active: () => boolean,
  begin: () => void,
  change: () => void,
  invalidate: () => void,
  height: () => number,
  sway: () => boolean,
  clearance?: () => DrawerBounds | undefined,
) {
  let look = 1,
    pace = 1
  function sensitivity(turnScale: number, walkScale: number) {
    look = turnScale
    pace = walkScale
  }
  const walkingSpeed = () => 1.15 * pace
  // Both axes contribute to the angular velocity of the upright camera.
  // Shift only accelerates user-controlled steps.
  function minimumTravelMs(metres: number, radians: number) {
    return 1000 * Math.max(metres / walkingSpeed(), radians / (MathUtils.degToRad(85) * look))
  }
  const keys = new Set<string>()
  const shifts = new Set<string>()
  let stickX = 0,
    stickY = 0
  const walking = () => keys.size > 0 || stickX !== 0 || stickY !== 0
  const facing = new Euler(0, 0, 0, 'YXZ')
  const feet = new Vector3()
  let lastTime = 0,
    stride = 0,
    bob = 0
  let drag: { id: number; x: number; y: number; moving: boolean } | undefined
  let looking = false
  const previous = { x: 0, y: 0, time: -Infinity }
  const captured = () => document.pointerLockElement === canvas
  function settle() {
    if (!bob) return
    camera.position.y = height()
    target.y -= bob
    bob = 0
    change()
  }
  function rest() {
    settle()
    stride = 0
  }
  function stopWalking() {
    keys.clear()
    shifts.clear()
    stickX = stickY = 0
    rest()
  }
  function halt() {
    stopWalking()
    drag = undefined
    looking = false
    previous.time = -Infinity
  }
  window.addEventListener('blur', halt)
  document.addEventListener('visibilitychange', halt)
  document.addEventListener('pointerlockchange', halt)
  document.addEventListener('fullscreenchange', halt)

  function takeControl() {
    begin()
    facing.setFromQuaternion(camera.quaternion)
  }
  function aim() {
    camera.rotation.copy(facing)
    camera.getWorldDirection(target).multiplyScalar(1.1).add(camera.position)
    change()
  }
  // At 0.002 rad/px an isolated 800 px recenter would yaw 92°. Above
  // 160 px (~18°), require a preceding swipe in that direction within
  // 50 ms. Never use a screen-sized warp to validate the next sample.
  // These are simulation thresholds, independent of the user's sensitivity.
  function accept(dx: number, dy: number, time: number, touch = false) {
    const distance = Math.hypot(dx, dy)
    const normal = touch ? Math.max(120, canvas.clientHeight * 0.2) : 160
    if (!Number.isFinite(distance) || distance > normal * 2) {
      previous.time = -Infinity
      return false
    }
    const dt = time - previous.time
    const sustained = dt >= 0 && dt <= 50 && dx * previous.x + dy * previous.y >= distance ** 2 / 3
    previous.x = dx
    previous.y = dy
    previous.time = time
    return distance <= normal || sustained
  }
  function turn(dx: number, dy: number, touch = false) {
    // Same mouse gain and YXZ order as Three's PointerLockControls.
    // A finger spans the display; a mouse must keep its gain in fullscreen.
    const scale = look * (touch ? 2.4 / Math.max(400, canvas.clientHeight) : 0.002)
    facing.y -= dx * scale
    // Preserve a steeper scripted gaze when resuming with horizontal input.
    facing.x = clamp(facing.x - dy * scale, Math.min(facing.x, -1.42), Math.max(facing.x, 1.42))
    aim()
  }

  // Pointer lock also produces pointermove on some browsers. Consume only
  // the relative mouse event in that mode. HUD taps never rotate the head.
  document.addEventListener('mousemove', (e) => {
    if (!active() || !captured() || (!e.movementX && !e.movementY)) return
    if (!accept(e.movementX, e.movementY, e.timeStamp)) return
    if (!looking) {
      takeControl()
      looking = true
    }
    turn(e.movementX, e.movementY)
  })
  canvas.addEventListener('contextmenu', (e) => {
    if (active()) e.preventDefault()
  })
  canvas.addEventListener('pointerdown', (e) => {
    // The first thumb can already own the walk pad. Only the pointer
    // that started this drag can turn the head or end the gesture.
    if (captured() || !active() || drag || (e.button !== 0 && e.button !== 2)) return
    if (!e.isPrimary && e.pointerType !== 'touch') return
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return
    previous.time = -Infinity
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moving: false }
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove', (e) => {
    const d = drag
    if (captured() || !d || d.id !== e.pointerId || !active()) return
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
    if (!d.moving && Math.hypot(dx, dy) <= 5) return
    // Rebase even on a discarded position jump so it cannot be replayed.
    d.x = e.clientX
    d.y = e.clientY
    const touch = e.pointerType === 'touch'
    if (!accept(dx, dy, e.timeStamp, touch)) return
    if (!d.moving) {
      takeControl()
      d.moving = true
    }
    turn(dx, dy, touch)
  })
  function release(e: PointerEvent) {
    if (drag?.id === e.pointerId) drag = undefined
  }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)
  canvas.addEventListener('lostpointercapture', release)

  // A tap or a speed change can fall between rendered frames. Charge
  // the elapsed distance at the old pace before changing either input.
  function flushStep() {
    const now = performance.now()
    if (walking() && now > lastTime) animate(now)
  }
  function startWalking() {
    takeControl()
    feet.copy(foot(camera.position))
    lastTime = performance.now()
  }
  function stick(dx: number, dy: number) {
    if (!active()) return false
    const magnitude = Math.hypot(dx, dy)
    const scale = Math.max(1, magnitude)
    const x = Number.isFinite(magnitude) ? dx / scale : 0
    const y = Number.isFinite(magnitude) ? dy / scale : 0
    if (x === stickX && y === stickY) return true
    if (walking()) flushStep()
    else startWalking()
    stickX = x
    stickY = y
    if (!walking()) rest()
    invalidate()
    return true
  }
  function walk(key: string, pressed: boolean) {
    key = key.toLowerCase().replace(/^key([wasd])$/, '$1')
    if (key === 'shift' || key === 'shiftleft' || key === 'shiftright') {
      if (pressed && !active()) return false
      if (pressed === shifts.has(key)) return pressed
      flushStep()
      if (pressed) shifts.add(key)
      else shifts.delete(key)
      return true
    }
    if (!pressed) {
      if (!keys.has(key)) return false
      flushStep()
      keys.delete(key)
      if (!walking()) rest()
      return true
    }
    if (!active() || !/^[wasd]$/.test(key)) return false
    if (keys.has(key)) return true
    if (!walking()) startWalking()
    keys.add(key)
    invalidate()
    return true
  }
  function animate(t: number) {
    if (!walking() || !active()) return false
    if (t <= lastTime) return true
    const dt = clamp((t - lastTime) / 1000, 0, 0.06)
    lastTime = t
    const x = Number(keys.has('d')) - Number(keys.has('a')) + stickX
    const z = Number(keys.has('w')) - Number(keys.has('s')) - stickY
    const magnitude = Math.hypot(x, z)
    const stepLength = dt * walkingSpeed() * (shifts.size ? 1.7 : 1) * Math.min(1, magnitude)
    const scale = magnitude ? stepLength / magnitude : 0
    const c = Math.cos(facing.y),
      s = Math.sin(facing.y)
    const eye = camera.position
    const oldX = eye.x,
      oldZ = eye.z
    // Step horizontally back to the aisle from close-up stations.
    if (Math.hypot(eye.x - feet.x, eye.z - feet.z) < 1e-6)
      stepOnFloor(feet, (x * c - z * s) * scale, (-x * s - z * c) * scale, clearance?.())
    const distance = Math.hypot(eye.x - feet.x, eye.z - feet.z)
    if (distance > 0) {
      const step = Math.min(1, stepLength / distance)
      eye.x += (feet.x - eye.x) * step
      eye.z += (feet.z - eye.z) * step
    }
    const travelled = Math.hypot(eye.x - oldX, eye.z - oldZ)
    stride += travelled / stepMetres(shifts.size > 0)
    // Distance-driven, never time-driven at a wall. Only the viewpoint
    // bobs. The feet and all saved poses are independent of this offset.
    bob = travelled > 0 && sway() ? Math.sin(stride * Math.PI * 2) * 0.0035 : 0
    eye.y = height() + bob
    aim()
    return true
  }
  return {
    walk,
    stick,
    halt,
    animate,
    stopWalking,
    sensitivity,
    minimumTravelMs,
    get fast() {
      return shifts.size > 0
    },
  }
}
