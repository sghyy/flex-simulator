import { PerspectiveCamera, Vector3 } from 'three'
import { screenReach } from './screenReach.ts'
type Point = { x: number; y: number }
type Screen = (x: number, y: number) => Vector3
type Reaches = (eye: Vector3, direction: Vector3, hit?: Point) => boolean

// Readability is a property of the projection. A gloved touch also
// requires a real wrist solution. Prefer the current pose, then search
// along horizontal paths towards a clear, face-on interaction position.
export function touchStance(
  camera: PerspectiveCamera,
  width: number,
  height: number,
  screen: Screen,
  eyeY: number,
  read: ReturnType<typeof screenReach>,
  canReach: Reaches,
  hit?: Point,
) {
  const centre = screen(512, 300)
  const direction = camera.getWorldDirection(new Vector3())
  if (read.readable && canReach(camera.position, direction, hit)) return 'here' as const
  const probe = camera.clone()
  const start = read.eye.clone()
  function possible(p: Vector3, point?: Point) {
    if (p.z < 0.3199 || p.z > 1.2) return false
    const look = centre.clone().sub(p).normalize()
    if (!canReach(p, look, point)) return false
    probe.position.copy(p)
    probe.lookAt(centre)
    return screenReach(probe, width, height, screen, eyeY).readable
  }
  // On the first approach prefer a pose that can reach every corner.
  // For a readable panel only require the requested point.
  const point = read.readable ? hit : undefined
  if (!read.readable && possible(start)) return { eye: start, target: centre }
  const to = new Vector3()
  let best: Vector3 | undefined
  let distance = Infinity
  const at = (x: number, z: number) => {
    to.set(x, eyeY, z)
    if (!possible(to, point)) return
    let lo = 0,
      hi = 1
    const p = new Vector3()
    for (let i = 0; i < 11; i++) {
      const t = (hi + lo) / 2
      if (possible(p.lerpVectors(start, to, t), point)) hi = t
      else lo = t
    }
    p.lerpVectors(start, to, hi)
    const d = p.distanceToSquared(start)
    if (d < distance) {
      best = p
      distance = d
    }
  }
  // Tall operators need more horizontal separation from the vertical
  // display. Offsetting the torso slightly left also frees the right elbow.
  const z = Math.max(0.326, centre.z + Math.abs(eyeY - centre.y) * 0.725)
  for (const offset of [0, -0.047, 0.047, -0.094]) {
    at(centre.x + offset, z)
    at(centre.x + offset, z + 0.063)
  }
  if (!best && hit && possible(start, hit)) best = start
  return best ? { eye: best, target: centre } : undefined
}
