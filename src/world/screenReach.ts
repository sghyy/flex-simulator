import { Vector2, Vector3, type Mesh, type PerspectiveCamera } from 'three'
import { sceneInsets } from '../ui/safeFrame.ts'

type ScreenPoint = (x: number, y: number) => Vector3

// Invert the front face's planar UVs. The actual panel has rounded corners,
// a bevel and a second face, so its first three vertices aren't screen axes.
export function screenMapper(mesh: Mesh): ScreenPoint {
  const { position, uv } = mesh.geometry.attributes
  const index = mesh.geometry.index
  const vertex = (i: number) => (index ? index.getX(i) : i)
  const texel = (i: number) => new Vector2(uv.getX(vertex(i)), uv.getY(vertex(i)))
  const point = (i: number) => {
    const v = vertex(i)
    return new Vector3(position.getX(v), position.getY(v), position.getZ(v))
  }
  let area = 0
  let face = -1
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const a = texel(i)
    // The display texture uses top-left origin and flipY=false. Its
    // outward-facing triangles have negative signed area in UV space.
    const span = texel(i + 1)
      .sub(a)
      .cross(texel(i + 2).sub(a))
    if (span < area) {
      area = span
      face = i
    }
  }
  if (face < 0) throw new Error('Missing touchscreen UV surface')
  const origin = point(face)
  const tx = point(face + 1).sub(origin)
  const ty = point(face + 2).sub(origin)
  const uv0 = texel(face)
  const a = texel(face + 1).sub(uv0)
  const b = texel(face + 2).sub(uv0)
  return (x, y) => {
    const delta = new Vector2(x / 1024, y / 600).sub(uv0)
    return mesh.localToWorld(
      origin
        .clone()
        .addScaledVector(tx, delta.cross(b) / area)
        .addScaledVector(ty, a.cross(delta) / area),
    )
  }
}

// A hit on the actual visible mesh is required before invoking assistance.
// CSS pixels, never the supersampled framebuffer, determine legibility.
export function screenReach(
  camera: PerspectiveCamera,
  width: number,
  height: number,
  screenPoint: ScreenPoint,
  eyeY = camera.position.y,
) {
  const corners = [screenPoint(0, 0), screenPoint(1024, 0), screenPoint(1024, 600), screenPoint(0, 600)]
  const centre = screenPoint(512, 300)
  const physicalWidth = corners[0].distanceTo(corners[1])
  const ratio = physicalWidth / corners[0].distanceTo(corners[3])
  const normal = corners[1].clone().sub(corners[0]).cross(corners[0].clone().sub(corners[3])).normalize()
  const lens = camera.projectionMatrix.elements
  const fx = (lens[0] * width) / 2
  const fy = (lens[5] * height) / 2
  const cx = ((1 - lens[8]) * width) / 2
  const cy = ((1 + lens[9]) * height) / 2
  // HUD dimensions and the glass use the same CSS-pixel viewport. An open
  // desktop panel may additionally shift the camera's projection centre.
  const safe = sceneInsets()
  const left = safe.left
  const right = Math.min(width - safe.right, 2 * cx)
  const top = Math.min(safe.top, height * 0.35)
  const bottom = height - Math.min(safe.bottom, height * 0.35)
  const cameraCopy = camera.clone()
  const facing = new Vector3()
  const projected = corners.map(() => new Vector2())
  function measure(inset = 0) {
    cameraCopy.updateMatrixWorld()
    const eye = cameraCopy.position
    let visible = facing.subVectors(eye, centre).normalize().dot(normal) >= 0.57
    for (let i = 0; i < 4; i++) {
      const p = facing.copy(corners[i]).applyMatrix4(cameraCopy.matrixWorldInverse)
      const x = cx - (fx * p.x) / p.z
      const y = cy + (fy * p.y) / p.z
      if (
        p.z >= -camera.near ||
        x < left + 4 + inset || x > right - 4 - inset ||
        y < top + inset || y > bottom - inset
      ) visible = false
      projected[i].set(x, y)
    }
    // Evaluate the far side too. A large bounding box seen edge-on can
    // leave the controls on that side unusable.
    const [a, b, c, d] = projected
    const w = Math.min(a.distanceTo(b), d.distanceTo(c))
    const h = Math.min(a.distanceTo(d), b.distanceTo(c))
    return { width: w, height: h, size: visible ? Math.min(w, h * ratio) : 0 }
  }
  const current = measure()
  // Camera copies below overwrite the scratch corner array, so keep the
  // actual display bounds before evaluating any prospective reading stance.
  const bounds = {
    left: Math.min(...projected.map(p => p.x)), right: Math.max(...projected.map(p => p.x)),
    top: Math.min(...projected.map(p => p.y)), bottom: Math.max(...projected.map(p => p.y)),
  }
  const eye = camera.position.clone().setY(eyeY)
  const target = camera.getWorldDirection(new Vector3()).add(eye)
  function centredAt(p: Vector3) {
    cameraCopy.position.copy(p)
    cameraCopy.lookAt(centre)
    // A little spare space at the edges lets the operator shift after
    // arrival without immediately clipping the opposite corner.
    return measure(12).size
  }
  // The screen is vertical. Its apparent height is proportional to
  // depth / (depth² + rise²), so a tall operator gets the clearest view
  // from farther away. Measure all four projected edges at that stance.
  const end = centre.clone().setY(eyeY)
  end.z = Math.max(0.32, centre.z + Math.abs(eyeY - centre.y))
  let best = centredAt(end)
  if (!best) {
    // A narrow usable area (for example with a panel open) can clip the
    // screen. Back up along its normal until the entire display fits.
    let near = end.z
    let far = 2.12
    for (let i = 0; i < 14; i++) {
      end.z = (near + far) / 2
      if (centredAt(end)) far = end.z
      else near = end.z
    }
    best = centredAt(end.setZ(far))
  }
  const room = Math.min(2 * Math.min(cx - left, right - cx) - 16, 2 * Math.min(cy - top, bottom - cy) * ratio)
  const desired = Math.max(1, Math.min(510, best * 0.96, room * 0.9))
  // Allow small movements after a guided approach without repeatedly
  // taking over the user's view.
  const readable = current.size >= desired * 0.84
  const result = { readable, eye, target, width: current.width, height: current.height, bounds }
  if (readable) return result

  target.copy(centre)
  if (centredAt(eye) >= desired * 0.84) return result
  // Keep the lens unchanged. Stop at the first useful point between the
  // current horizontal position and the best straight-on reading position.
  function move(t: number) {
    eye.lerpVectors(camera.position, end, t)
    eye.y = eyeY
    eye.z = Math.max(eye.x < 0.5 ? 0.34 : 0.32, eye.z)
  }
  let lo = 0,
    hi = 1
  for (let i = 0; i < 14; i++) {
    const t = (lo + hi) / 2
    move(t)
    if (centredAt(eye) >= desired) hi = t
    else lo = t
  }
  move(hi)
  return result
}
