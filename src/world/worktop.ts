import * as T from 'three'
import { createToolDrawer, metalwork } from './toolDrawer.ts'
import { enamelFace, enamelFinish } from './benchFinish.ts'

// All receivers and furniture use the original lighting probe as local frame.
// +Z is towards the user. The deck, camera and light field never move.
export const benchOrigin = new T.Vector3(0.232, -0.153, -0.254)
export const front = 0.1 - benchOrigin.z
const rear = -0.72
const radius = 0.84

// Shape coordinates are (X, -Z). Round both ends of the chord into the
// gallery arc with tangent fillets, including the recessed trim and footing.
function outline(show: boolean, inset: number) {
  const s = new T.Shape()
  const d = front - inset
  if (!show) {
    const x = 1.8 - inset
    s.moveTo(-x, -d)
    s.lineTo(x, -d)
    s.lineTo(x, -rear - inset)
    s.lineTo(-x, -rear - inset)
  } else {
    const r = radius - inset
    const fillet = 0.062 - inset
    const y = d - fillet
    const angle = Math.asin(y / (r - fillet))
    const x = Math.cos(angle) * (r - fillet)
    s.moveTo(x, -d)
    s.absarc(x, -y, fillet, -Math.PI / 2, -angle, false)
    s.absarc(0, 0, r, -angle, Math.PI + angle, false)
    s.absarc(-x, -y, fillet, Math.PI + angle, 1.5 * Math.PI, false)
  }
  s.closePath()
  return s
}

export function worktopGeometry(show: boolean, inset = 0) {
  return new T.ShapeGeometry(outline(show, inset), 96)
}

export function furniture(parent: T.Group, show: boolean) {
  const mat = (color: number, roughness: number, metalness = 0) =>
    new T.MeshStandardMaterial({ color, roughness, metalness })
  const steel = mat(0x868d92, 0.31, 0.83)
  const dark = mat(0x252931, 0.38, 0.45)
  if (show) {
    function tier(name: string, m: T.Material, inset: number, top: number, depth: number) {
      const geometry = new T.ExtrudeGeometry(outline(true, inset), {
        depth,
        bevelEnabled: false,
        curveSegments: 96,
      })
      const mesh = new T.Mesh(geometry.rotateX(-Math.PI / 2), m)
      mesh.position.y = top - depth
      mesh.name = name
      parent.add(mesh)
    }
    tier('Podium', dark, 0.0002, -0.00025, 0.042)
    tier('Spun edge', steel, 0.0004, -0.042, 0.004)
    tier('Recess', mat(0x080b11, 0.53), 0.008, -0.046, 0.023)
    tier(
      'Inset light',
      new T.MeshStandardMaterial({
        emissive: 0xaae0e2,
        emissiveIntensity: 0.8,
        color: 0,
      }),
      0.007,
      -0.055,
      0.002,
    )
    tier('Base', mat(0x161a21, 0.47, 0.31), 0.001, -0.069, 0.9)
    // Roll a narrow metal edge along the actual perimeter, not a complete ring.
    const points = outline(true, 0.003).getSpacedPoints(400)
    const curve = new T.CatmullRomCurve3(
      points.slice(0, -1).map((p) => new T.Vector3(p.x, -0.003, -p.y)),
      true,
    )
    parent.add(new T.Mesh(new T.TubeGeometry(curve, 400, 0.003, 10, true), steel))
    return
  }
  const enamel = mat(0x95a4a5, 0.48, 0.09)
  enamel.map = enamelFinish()
  const fascia = mat(0x64767a, 0.51, 0.11)
  steel.color.setHex(0x99a1a3)
  steel.roughness = 0.37
  const panels = metalwork(parent)
  const { block } = panels
  const middle = (front + rear) / 2
  const depth = front - rear
  block(mat(0x8e989a, 0.4), 3.6, 0.051, depth, 0, -0.026, middle, 0.003)
  // Keep the worktop and its baked illumination fixed. The front-left
  // drawer needs a real cavity through the formerly solid island.
  const leftmost = -2.5 * 0.589
  const drawer = createToolDrawer(leftmost, front - 0.034, steel, enamel)
  parent.add(drawer.root)
  block(dark, 3.545, 0.573, depth - 0.09, 0, -0.5685, middle)
  block(dark, 2.969, 0.237, depth - 0.09, 0.288, -0.1635, middle)
  block(dark, 0.024, 0.237, depth - 0.09, -1.7605, -0.1635, middle)
  block(dark, 0.552, 0.237, 0.49, leftmost, -0.1635, rear + 0.29)
  block(dark, 3.43, 0.132, depth - 0.19, 0, -0.834, middle)
  for (const sign of [-1, 1]) {
    const face = middle + (depth / 2 - 0.034) * sign
    // A continuous, softly rounded nosing and recessed rubber seal avoid
    // hairline intersections between the quartz and its metal edge.
    block(steel, 3.585, 0.008, 0.005, 0, -0.043, face + 0.034 * sign)
    block(dark, 3.579, 0.005, 0.005, 0, -0.049, face + 0.033 * sign, 0.001)
    block(dark, 3.559, 0.022, 0.017, 0, -0.063, face - 0.008 * sign)
    for (let i = 0; i < 6; i++) {
      const x = (i - 2.5) * 0.589
      // Fixed fascia behind the external receiver. No drawer opens into it.
      if (sign === 1 && i === 3) {
        block(fascia, 0.585, 0.705, 0.025, x, -0.4375, face)
        continue
      }
      if (sign !== 1 || i !== 0) {
        enamelFace(block(enamel, 0.585, 0.19, 0.025, x, -0.18, face, 0.003), false, sign)
        panels.pull(steel, x, -0.123, face, sign)
      }
      enamelFace(block(enamel, 0.585, 0.5, 0.025, x, -0.54, face), true, sign)
      panels.pull(steel, x, -0.338, face, sign)
    }
  }
  panels.finish()
  return drawer
}
