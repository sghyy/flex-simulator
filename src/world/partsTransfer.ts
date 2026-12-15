import { Box3, BoxGeometry, Group, InstancedMesh, MathUtils, Mesh, MeshStandardMaterial, Vector3, type Object3D, type PerspectiveCamera, type Scene } from 'three'
import { marker, type ActionPrompt, type HandFrame, type ManualAction } from '../flex/visual/manualAction.ts'
import { layouts } from '../bench/layout.ts'
import type { OperatorGuide } from './installationCamera'
import type { WorkStation } from './workPositions'

const V = Vector3
const ease = MathUtils.smoothstep
type Wait = (point: ActionPrompt, station: WorkStation, resume: () => void, travel?: number) => void

// Only a moving preview. Never reparent an installed device node, consume a
// stock slot or mutate a GLB material. Clones share the original buffers.
function copyPart(node: Object3D) {
  node.updateWorldMatrix(true, true)
  const copy = node.clone()
  node.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale)
  copy.visible = true
  copy.updateMatrixWorld(true)
  const box = new Box3()
  copy.traverseVisible((part) => {
    if (!(part instanceof Mesh)) return
    const geometry = part instanceof InstancedMesh ? part : part.geometry
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    if (geometry.boundingBox) box.union(geometry.boundingBox.clone().applyMatrix4(part.matrixWorld))
  })
  if (box.isEmpty()) box.expandByPoint(copy.position)
  return { copy, box }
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
  function discard(copy: Object3D) {
    copy.removeFromParent()
    copy.traverse((o) => { if (o instanceof InstancedMesh) o.dispose() })
  }
  function clear() {
    active = undefined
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
    const bounds = new Box3()
    copy.updateMatrixWorld(true)
    copy.traverseVisible((o) => {
      if (!(o instanceof Mesh)) return
      const g = o instanceof InstancedMesh ? o : o.geometry
      if (!g.boundingBox) g.computeBoundingBox()
      if (g.boundingBox) bounds.union(g.boundingBox.clone().applyMatrix4(o.matrixWorld))
    })
    if (bounds.isEmpty()) bounds.expandByPoint(start)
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
    const grips = frame.grips.map((g) => ({ ...g, point: g.point.clone() }))
    const holding = { grips }
    function pose(point: Vector3, weight: number) {
      copy.position.copy(start).add(point).sub(dock)
      for (const [i, g] of grips.entries()) {
        g.point.copy(frame.grips[i].point).add(point).sub(dock)
        g.weight = weight
      }
      manual.present(holding)
    }
    let elapsed = 0
    const lift = 760
    const approach = 860
    const handHeight = Math.max(0.09, dock.y - bounds.min.y + origin.y + 0.10)
    // Carry in front of the operator, outside the frame posts. Interpolate
    // in world metres. Hands and object use the exact same displacement.
    const carry = () => new V(
      camera.position.x, Math.max(handHeight, Math.min(0.39, camera.position.y - 0.37)),
      Math.max(0.213, camera.position.z - 0.322),
    )
    const begin = () => {
      const raised = carry()
      let walk: number | undefined
      active = (dt) => {
        elapsed += dt
        if (elapsed < lift) {
          const u = ease(elapsed, 211, lift)
          const point = from.clone().lerp(raised, u)
          point.y += Math.sin(Math.PI * u) * 0.044
          pose(point, leaving ? 1 : ease(elapsed, 0, 220))
          return
        }
        if (walk === undefined) walk = guide.observe(station, dest)
        pose(carry(), 1)
        if (elapsed < lift + walk) return
        active = undefined
        wait(dest, station, () => {
          const held = copy.position.clone().sub(start).add(dock)
          elapsed = 0
          active = (ms) => {
            elapsed += ms
            const u = ease(elapsed, 0, approach)
            const point = held.clone().lerp(to, u)
            point.y += 0.042 * Math.sin(Math.PI * u)
            pose(point, leaving ? 1 - ease(elapsed, approach, approach + 360) : 1)
            if (elapsed < approach + (leaving ? 360 : 0)) return
            active = undefined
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
    tick(dt: number) {
      if (!active) return false
      active(dt)
      invalidate()
      return true
    },
  }
}
export type PartsTransfer = ReturnType<typeof partsTransfer>
