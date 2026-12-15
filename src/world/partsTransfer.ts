import { Box3, BoxGeometry, Group, InstancedMesh, MathUtils, Mesh, MeshStandardMaterial, Quaternion, Vector3, type Object3D, type PerspectiveCamera, type Scene } from 'three'
import { contactPhase, marker, type ActionPrompt, type HandFrame, type ManualAction } from '../flex/visual/manualAction.ts'
import { layouts } from '../bench/layout.ts'
import type { OperatorGuide } from './installationCamera'
import type { WorkStation } from './workPositions'

const V = Vector3
const ease = MathUtils.smoothstep
type Wait = (point: ActionPrompt, station: WorkStation, resume: () => void, travel?: number) => void

// Animation effort, not a mass estimate. Large parts are brought closer to
// the body. Feet and torso finish turning before the part meets its support.
const handling = {
  light:   { load: 0.22, reach: 0.341, grasp: 212, lift: 495, lower: 640, settle: 65,  release: 255 },
  regular: { load: 0.45, reach: 0.325, grasp: 246, lift: 590, lower: 724, settle: 95,  release: 298 },
  heavy:   { load: 0.76, reach: 0.298, grasp: 280, lift: 705, lower: 835, settle: 134, release: 355 },
  large:   { load: 1,    reach: 0.283, grasp: 310, lift: 810, lower: 920, settle: 165, release: 396 },
}
type CarryState = {
  load: number
  kind: keyof typeof handling
  phase: 'grasp' | 'lift' | 'carry' | 'wait' | 'lower' | 'settle' | 'release'
  leaving: boolean
}

function handlingKind(name: string, id: string): CarryState['kind'] {
  if (name === 'mod-tower' || name === 'mod-cycler') return 'large'
  if (/^mod-(shaker|reader|vacuum|temperature)$/.test(name) || /^mount-(head|grip)/.test(id)) return 'heavy'
  if (/^(col\d|Install\.AccessPanel|mod-(readerLid|.*Plate|staging|collar.*|spacer.*|chuteCover))$/.test(name))
    return 'light'
  return 'regular'
}

// Only a moving preview. Never reparent an installed device node, consume a
// stock slot or mutate a GLB material. Clones share the original buffers.
function copyPart(node: Object3D) {
  node.updateWorldMatrix(true, true)
  const copy = node.clone()
  node.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale)
  copy.visible = true
  return { copy, box: visibleBounds(copy) }
}

function visibleBounds(copy: Object3D) {
  copy.updateMatrixWorld(true)
  const box = new Box3()
  copy.traverseVisible((part) => {
    if (!(part instanceof Mesh)) return
    const geometry = part instanceof InstancedMesh ? part : part.geometry
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    if (geometry.boundingBox) box.union(geometry.boundingBox.clone().applyMatrix4(part.matrixWorld))
  })
  if (box.isEmpty()) box.expandByPoint(copy.position)
  return box
}

// The wide rail lies in front of p1-p3. The large service area is opposite
// the tool drawer, beyond the stacker and all five persistent inventory slots.
export function serviceSpot(origin: Vector3, size: Vector3, used: Box3[]) {
  const { wide, expansion } = layouts.lab
  for (const area of [wide!, expansion!]) {
    const w = area.w / 1000
    const d = area.h / 1000
    const x = origin.x + area.x / 1000
    const z = origin.z + area.z / 1000
    if (size.x > w || size.z > d + (area === wide ? 0.045 : 0)) continue
    const centre = new V(x, origin.y + 0.055 + size.y / 2, z)
    for (let row = 0; row === 0 || row * 0.02 + size.z < d; row++) {
      centre.z = area === wide ? z + 0.023 : z + (d - size.z) / 2 - row * 0.02
      for (let dx = 0; dx + size.x <= w + 1e-6; dx += 0.02) {
        // Reserve the far end for mid-depth covers. Deep chutes then fit
        // alongside them, leaving contiguous space for the linked plates.
        const fromRight = area === expansion && size.z > 0.131 && size.z <= 0.21
        centre.x = x + (fromRight ? 1 : -1) * ((w - size.x) / 2 - dx)
        const place = new Box3().setFromCenterAndSize(centre, size).expandByScalar(0.008)
        if (used.every((other) => !other.intersectsBox(place))) return place
      }
    }
  }
}

export function partsTransfer(
  scene: Scene,
  camera: PerspectiveCamera,
  origin: Vector3,
  manual: ManualAction,
  guide: OperatorGuide,
  invalidate: () => void,
) {
  const contents = new Group()
  contents.name = 'Service bench · temporary parts'
  const parked = new Map<Object3D, { copy: Object3D; place: Box3; support: Group }>()
  const block = new BoxGeometry()
  const rubber = new MeshStandardMaterial({ color: 0x35464d, roughness: 0.83 })
  const trim = new MeshStandardMaterial({ color: 0x97afac, roughness: 0.61 })
  function cradle(place: Box3, size: Vector3) {
    const group = new Group()
    group.name = 'Service bench · padded cradle'
    group.position.copy(place.getCenter(new V())).setY(origin.y)
    // Leave room for the operator's fingers below both side lips.
    const depth = Math.max(0.032, size.z * 0.82)
    for (const side of [-1, 1]) {
      const bar = new Mesh(block, rubber)
      bar.scale.set(Math.min(0.044, size.x * 0.2), 0.055, depth)
      bar.position.set(side * size.x * 0.21, 0.0275, 0)
      const band = new Mesh(block, trim)
      band.position.copy(bar.position)
      band.scale.copy(bar.scale).addScalar(0.0006).setY(0.005)
      bar.castShadow = bar.receiveShadow = true
      group.add(bar, band)
    }
    contents.add(group)
    return group
  }
  const removed = new Set<Object3D>()
  const delivered = new Set<Object3D>()
  let active: ((delta: number) => void) | undefined
  let state: CarryState | undefined
  let sample: ((yaw?: number, stride?: number) => void) | undefined
  function discard(copy: Object3D) {
    copy.removeFromParent()
    copy.traverse((o) => { if (o instanceof InstancedMesh) o.dispose() })
  }
  function clear() {
    active = undefined
    state = undefined
    sample = undefined
    for (const { copy } of parked.values()) discard(copy)
    parked.clear()
    removed.clear()
    delivered.clear()
    contents.clear().removeFromParent()
  }
  function reserve(frame: HandFrame) {
    const node = frame.payload!
    const existing = parked.get(node)
    if (existing) return existing
    frame.solid?.()
    const { copy, box } = copyPart(node)
    const place = serviceSpot(origin, box.getSize(new V()), Array.from(parked.values(), (p) => p.place))
    if (!place) {
      discard(copy)
      return
    }
    copy.position.add(place.getCenter(new V()).sub(box.getCenter(new V())))
    if (!contents.parent) scene.add(contents)
    contents.add(copy)
    const part = { copy, place, support: cradle(place, box.getSize(new V())) }
    parked.set(node, part)
    return part
  }
  function prepare(frame?: HandFrame) {
    if (frame?.payload) reserve(frame)
  }
  function mask() {
    for (const node of removed) node.visible = false
  }
  function move(frame: HandFrame, station: WorkStation, wait: Wait) {
    const node = frame.payload
    const cue = frame.marker
    if (!node || !cue || !frame.grips.length) return false
    const leaving = !!frame.departing
    if (removed.has(node) && cue.kind === 'place') {
      removed.delete(node)
      delivered.delete(node)
    }
    if (removed.has(node)) {
      manual.present()
      return true
    }
    if (!leaving && (cue.kind !== 'place' || delivered.has(node))) return false
    const resting = reserve(frame)
    if (!resting) return false
    const { copy, place } = resting
    // Re-snapshot the actual arrival orientation, which can differ from the
    // unmounted incoming preview (notably on the right bank).
    frame.solid?.()
    node.updateWorldMatrix(true, true)
    node.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale)
    const start = copy.position.clone()
    const bounds = visibleBounds(copy)
    const delta = place.getCenter(new V()).sub(bounds.getCenter(new V()))
    const dock = cue.point.clone()
    const shelf = dock.clone().add(delta)
    const id = cue.id
    const bench = marker(leaving ? 'place' : 'take', shelf, 0.072, 'bench/' + (leaving ? 'store/' : 'take/') + id)
    const dest = leaving ? bench : cue
    const from = leaving ? dock : shelf
    const to = leaving ? shelf : dock
    node.visible = false
    if (leaving) removed.add(node)
    else delivered.add(node)
    const kind = handlingKind(node.name, id)
    const profile = handling[kind]
    const action: CarryState = { kind, phase: 'grasp', load: 0, leaving }
    const rotation = copy.quaternion.clone()
    const up = new V(0, 1, 0)
    const turn = new Quaternion()
    const grips = frame.grips.map((g) => ({ ...g, point: g.point.clone(), axis: g.axis.clone() }))
    const holding = { grips }
    // The preview, contacts and grip directions all follow one rigid
    // transform around the grasp centre, including on a turn mid-stride.
    function pose(point: Vector3, yaw: number, weight = 1, brace = weight) {
      turn.setFromAxisAngle(up, yaw)
      copy.position.copy(start).sub(dock).applyQuaternion(turn).add(point)
      copy.quaternion.copy(turn).multiply(rotation)
      for (const [i, g] of grips.entries()) {
        const source = frame.grips[i]
        g.point.copy(source.point).sub(dock).applyQuaternion(turn).add(point)
        g.axis.copy(source.axis).applyQuaternion(turn)
        g.weight = g.role === 'brace' ? brace : weight
        g.phase = contactPhase(g.weight, action.phase === 'grasp')
      }
      manual.present(holding)
    }
    const handHeight = Math.max(0.09, dock.y - bounds.min.y + origin.y + 0.10)
    const direction = new V()
    function heading() {
      camera.getWorldDirection(direction)
      return Math.atan2(-direction.x, -direction.z)
    }
    const carried = new V()
    function carry(yaw: number, sway: number) {
      const sin = Math.sin(yaw), cos = Math.cos(yaw)
      const eye = camera.position
      // Protect the rear corner of the actual rotated load, not just the
      // marker. Past the right post a tower must travel down the side.
      const rear = (dock.z - bounds.min.z) * cos +
        (sin > 0 ? bounds.max.x - dock.x : dock.x - bounds.min.x) * Math.abs(sin)
      const x = eye.x - sin * profile.reach
      const z = eye.z - cos * profile.reach
      const safe = Math.max(z, 0.128 + rear)
      const height = Math.min(0.39, eye.y - 0.34 - profile.load * 0.041)
      return carried.set(x, Math.max(handHeight, height) + sway, MathUtils.lerp(safe, z, ease(x, 0.69, 0.98)))
    }
    // Pick straight up first. In reverse, align above the cradle before
    // putting weight on it. Avoid sliding the feet across the support.
    const point = new V()
    function arc(end: Vector3, yaw: number, u: number) {
      const travel = ease(u, 0.14, 1)
      point.copy(end).lerp(carried, travel)
      point.y = MathUtils.lerp(end.y, carried.y, ease(u, 0, 0.9)) +
        0.047 * (ease(u, 0, 0.32) - ease(u, 0.37, 1))
      pose(point, yaw * ease(u, 0.19, 0.89))
    }
    const begin = () => {
      state = action
      let yaw = MathUtils.clamp(heading(), -1.18, 1.18)
      carry(yaw, 0)
      let elapsed = 0
      const clasp = leaving ? 0 : profile.grasp
      const lift = clasp + profile.lift
      let walk: number | undefined
      active = (dt) => {
        elapsed += dt
        if (elapsed < clasp) {
          // Support first, then close the guiding hand. Neither hand
          // should be chasing a moving part while still approaching it.
          pose(from, 0, ease(elapsed, 38, clasp), ease(elapsed, 0, clasp - 32))
          return
        }
        action.load = profile.load * (leaving ? 1 : ease(elapsed, clasp, clasp + 135))
        if (elapsed < lift) {
          action.phase = 'lift'
          arc(from, yaw, (elapsed - clasp) / profile.lift)
          return
        }
        if (walk === undefined) walk = guide.observe(station, dest)
        const previous = yaw
        const envelope = ease(elapsed - lift, 0, 154) * ease(lift + walk - elapsed, 0, 154)
        action.phase = 'carry'
        sample = (angle = heading(), stride = 0) => {
          // The same tick can be resampled after the view has advanced.
          // Integrate once from the saved heading, never from the fallback.
          const desired = MathUtils.clamp(angle, -1.18, 1.18)
          yaw = MathUtils.damp(previous, desired, 10 - 3 * profile.load, dt / 1000)
          const sway = Math.sin(stride * 9.5) * (0.005 - 0.003 * profile.load) * envelope
          pose(carry(yaw, sway), yaw)
        }
        sample()
        if (elapsed < lift + walk) return
        active = undefined
        action.phase = 'wait'
        wait(dest, station, () => {
          elapsed = 0
          active = (ms) => {
            elapsed += ms
            const seat = elapsed - profile.lower
            const release = seat - profile.settle
            if (seat < 0) {
              action.phase = 'lower'
              arc(to, yaw, 1 - elapsed / profile.lower)
              return
            }
            if (release < 0) {
              action.phase = 'settle'
              // On arrival at the device the mounting motion takes the
              // still-held part. Only the service cradle unloads the hands.
              if (leaving) action.load = profile.load * (1 - ease(seat, 0, profile.settle))
              pose(to, 0)
              return
            }
            if (leaving && release < profile.release) {
              action.phase = 'release'
              action.load = 0
              pose(to, 0, 1 - ease(release, 0, profile.release - 42), 1 - ease(release, 45, profile.release))
              return
            }
            pose(to, 0)
            active = undefined
            state = undefined
            if (!leaving) {
              node!.visible = true
              discard(copy)
              resting.support.removeFromParent()
              parked.delete(node!)
              manual.present(frame)
            } else manual.present()
          }
        }, 0)
      }
      invalidate()
    }
    if (leaving) begin()
    else {
      copy.position.copy(start).add(delta)
      manual.present()
      wait(bench, station, begin)
    }
    return true
  }
  return {
    move, clear, prepare, mask,
    get count() { return parked.size },
    get moving() { return !!active },
    get state(): Readonly<CarryState> | undefined { return state },
    syncPose(yaw?: number, stride?: number) {
      sample?.(yaw, stride)
      sample = undefined
    },
    tick(dt: number) {
      sample = undefined
      if (!active) return false
      active(dt)
      invalidate()
      return true
    },
  }
}
export type PartsTransfer = ReturnType<typeof partsTransfer>
