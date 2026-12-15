import * as T from 'three'
import type { OperatorPose } from './operatorBody.ts'

export type ArmJoints = {
  shoulder: T.Vector3
  elbow: T.Vector3
  wrist: T.Vector3
  rotation: T.Quaternion
}

const tau = Math.PI * 2
const { cos, sin } = Math
const zAxis = new T.Vector3(0, 0, 1)

// Fine cotton twill. At a 32 mm repeat, mip filtering removes the weave
// before it turns into sparkle as the hands move away from the camera.
function cotton() {
  const size = 128
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x)
      const warp = (x * tau) / 4,
        weft = (y * tau) / 4
      const cross = 0.5 + 0.5 * cos((warp + weft) * 0.25)
      pixels[i] = Math.round(127.5 + sin(warp) * (3 + 12 * cross))
      pixels[i + 1] = Math.round(127.5 + sin(weft) * (15 - 12 * cross))
      pixels[i + 2] = 254
      pixels[i + 3] = 255
    }
  const normalMap = new T.DataTexture(pixels, size, size)
  normalMap.wrapS = normalMap.wrapT = T.RepeatWrapping
  normalMap.magFilter = T.LinearFilter
  normalMap.minFilter = T.LinearMipmapLinearFilter
  normalMap.generateMipmaps = true
  normalMap.anisotropy = 4
  normalMap.needsUpdate = true
  const material = new T.MeshStandardMaterial({ vertexColors: true, normalMap, roughness: 0.91 })
  material.name = 'Cotton twill'
  return material
}

// Sew the details of each garment into a single indexed surface. Fold depth,
// hems and overlaps survive grazing angles when the wearer looks straight down.
class Cloth {
  positions: number[] = []
  colors: number[] = []
  indices: number[] = []
  uv: number[] = []

  vertex(x: number, y: number, z: number, shade = 1, u = x / 0.032, v = y / 0.032) {
    this.uv.push(u, v)
    this.positions.push(x, y, z)
    this.colors.push(shade * 0.885, shade * 0.943, shade)
  }

  grid(cols: number, rows: number, sample: (u: number, v: number, row: number) => void, wrap = false) {
    const width = cols + (wrap ? 0 : 1)
    const base = this.positions.length / 3
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j < width; j++) {
        sample(j / cols, i / rows, i)
        if (i && j < cols) {
          const a = base + (i - 1) * width + j
          const b = base + (i - 1) * width + ((j + 1) % width)
          this.indices.push(a, b, a + width, b, b + width, a + width)
        }
      }
    }
  }

  build() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    g.setIndex(this.indices)
    g.computeVertexNormals()
    return g
  }
}

function jacket() {
  const cloth = new Cloth()
  // Height relative to the shoulder line, half width and front depth in metres.
  const profile = [
    [0.04, 0.066, 0.057],
    [0.034, 0.109, 0.078],
    [0.018, 0.151, 0.093],
    [0, 0.169, 0.107],
    [-0.035, 0.177, 0.13],
    [-0.09, 0.181, 0.142],
    [-0.158, 0.184, 0.148],
    [-0.24, 0.176, 0.145],
    [-0.33, 0.169, 0.147],
    [-0.44, 0.18, 0.155],
    [-0.58, 0.198, 0.158],
    [-0.85, 0.214, 0.163],
  ]
  function section(y: number) {
    let i = 1
    while (i < profile.length - 1 && profile[i][0] > y) i++
    const a = profile[i - 1],
      b = profile[i]
    const t = (y - a[0]) / (b[0] - a[0])
    return { w: T.MathUtils.lerp(a[1], b[1], t), d: T.MathUtils.lerp(a[2], b[2], t) }
  }
  // Match stitch lines and patch pockets to the same draped front.
  function drape(x: number, y: number) {
    const fall = 0.5 + 0.5 * cos(y * 13 + x * 4)
    return (
      T.MathUtils.smoothstep(Math.abs(x), 0.014, 0.046) *
      ((0.0028 + 0.0018 * fall) * sin(x * 59 + 1.5 * sin(y * 8)) +
        0.0015 * sin(x * 114 - y * 16) +
        0.0017 * cos(9 * x + 30 * y))
    )
  }
  function depth(x: number, y: number) {
    const { w, d } = section(y)
    return d * Math.sqrt(Math.max(0, 1 - (x / w) ** 2)) + drape(x, y)
  }
  cloth.grid(
    96,
    84,
    (u, v) => {
      const y = 0.04 - 0.89 * v
      const { w, d } = section(y)
      const x = w * sin(u * tau)
      const front = cos(u * tau)
      const z = front * (front >= 0 ? d : 0.126) + drape(x, y)
      const hem = 1 - 0.21 * Math.exp(-Math.abs(Math.abs(x) - 0.017) * 200)
      cloth.vertex(x, y, -z, hem * (0.9 + 0.045 * cos(59 * x + 1.5 * sin(y * 8)) - 0.1 * v))
    },
    true,
  )
  // Fold the fabric under along all four edges. Otherwise the wearer
  // would see air between the lapels and shirt when looking across them.
  function patch(x: number, y: number, lift: number, edge: number, tint: number) {
    const fold = T.MathUtils.smoothstep(edge, 0, 1)
    cloth.vertex(x, y, -depth(x, y) - T.MathUtils.lerp(-0.0015, lift, fold), tint * (0.6 + 0.4 * fold))
  }

  // The turn-back over the central fasteners has a pair of lockstitches.
  cloth.grid(24, 80, (u, v) => {
    const x = (u - 0.5) * 0.034,
      y = -0.028 - v * 0.81
    const edge = Math.min(u, 1 - u) * 24
    const stitch = Math.abs(edge - 3) < 0.1
    patch(
      x,
      y,
      stitch ? 0.0037 : 0.0045,
      Math.min(edge, v * 80, (1 - v) * 80),
      stitch ? 0.74 : edge < 2 ? 0.84 : 0.99,
    )
  })
  const snap = [
    [0.00008, 0.0068, 0.8],
    [0.004, 0.0068, 0.82],
    [0.005, 0.0078, 1],
    [0.0061, 0.0077, 0.99],
    [0.0066, 0.0063, 0.75],
    [0.0069, 0.004, 0.39],
    [0.0086, 0.0032, 0.59],
  ]
  for (let i = 0; i < 8; i++) {
    const y = -0.105 - 0.091 * i
    cloth.grid(
      20,
      snap.length - 1,
      (u, _, k) => {
        const [radius, h, tint] = snap[k]
        const x = radius * cos(tau * u),
          dy = radius * sin(tau * u)
        cloth.vertex(x, y + dy, -depth(x, y + dy) - h, tint)
      },
      true,
    )
  }

  for (const side of [-1, 1]) {
    // Fitted lapels. The facing rolls softly into the button band.
    cloth.grid(24, 28, (u, v) => {
      const across = side === 1 ? u : 1 - u
      const w = (1 - v) * 0.055 + 0.008
      const x = side * ((1 - v) * 0.055 + 0.01 + w * across)
      const y = 0.012 - v * 0.143 - 0.013 * across
      const lift = (1 - v) * (0.0065 + 0.007 * sin(across * Math.PI)) + 0.004
      const stitch = Math.abs(across * 24 - 21) < 0.1
      const edge = Math.min(24 * u, 24 * (1 - u), 28 * v, 28 * (1 - v))
      patch(x, y, lift - (stitch ? 0.0006 : 0), edge, stitch ? 0.72 : edge < 2 ? 0.86 : 1)
    })
  }
  // One continuous pocket with turned side seams and a stitched welt.
  cloth.grid(32, 40, (u, v) => {
    const x = -0.145 + 0.112 * u
    const y = -0.121 - 0.128 * v - 0.008 * (1 - Math.abs(2 * u - 1)) * v ** 5
    const edge = Math.min(32 * u, 32 * (1 - u), 40 * (1 - v))
    const lift = 0.005 + 0.005 * Math.sin(u * Math.PI) + (v < 0.1 ? 0.002 : 0)
    const stitch = Math.abs(edge - 2) < 0.1 || Math.abs(v * 40 - 4) < 0.1
    patch(
      x,
      y,
      lift - (stitch ? 0.0008 : 0),
      Math.min(edge, 40 * v),
      stitch ? 0.63 : edge < 2 ? 0.78 : 0.95,
    )
  })
  return cloth.build()
}

// Sleeve bind coordinates run up +Z from the wrist. The short cuff is
// driven by the wrist so the blue nitrile edge and knit never separate.
// A bisector at the elbow keeps volume as the forearm folds onto the biceps.
function sleeve() {
  const cloth = new Cloth()
  const indices: number[] = [],
    weights: number[] = []
  // Axial position, horizontal and vertical radii (mm), optional seam shade.
  const rows = [
    [31, 27, 20, 0.5],
    [37, 30, 24, 0.64],
    [40, 32, 26, 0.74],
    [43, 36, 31, 0.91],
    [46, 37, 32],
    [47, 37, 32, 0.92],
    [48, 36.85, 31.85, 0.7],
    [49, 37.3, 32.3, 0.97],
    [55, 38, 33],
    [58, 38, 33, 0.86],
    [60, 37, 32, 0.65],
    [62, 38, 33, 0.75],
    [65, 42, 36],
    [70, 44, 39],
    [79, 45, 40],
    [85, 44, 40, 0.91],
    [95, 47, 42],
    [111, 48, 43],
    [125, 48.5, 44.5],
    [133, 49, 45],
    [145, 48, 44, 0.91],
    [155, 51, 47],
    [173, 53, 48],
    [193, 54, 51],
    [200, 52, 49, 0.91],
    [211, 56, 51],
    [225, 57, 52],
    [235, 55, 51, 0.94],
    [241, 58, 52],
    [247, 56, 50, 0.9],
    [254, 58, 52],
    [260, 58, 52],
    [266, 59, 53],
    [272, 58, 51, 0.93],
    [281, 59, 54],
    [294, 60, 55],
    [305, 58, 54, 0.92],
    [322, 60, 55],
    [350, 60, 57],
    [390, 62, 58],
    [445, 64, 59],
    [472, 67, 60],
    [499, 66, 62],
    [507, 65, 61, 0.88],
    [511, 66, 62],
    [532, 67, 63],
    [552, 66, 63],
    [570, 63, 60],
    [589, 54, 51],
    [603, 42, 39],
    [612, 25, 24],
    [616, 0.1, 0.1],
  ]
  cloth.grid(
    40,
    rows.length - 1,
    (u, _, i) => {
      const [z, rx, ry, shade = 1] = rows[i]
      const a = u * tau
      const radius = 0.029 * cos(7 * a + z * 0.01) + 0.018 * sin(4 * a - z * 0.019)
      const gather = Math.exp(-Math.abs(z - 68) / 38)
      const creases = 0.023 * sin(13 * a + z * 0.016) * gather + 0.011 * sin(3 * a + z * 0.038)
      const r = 1 + radius + creases
      const skew = Math.min(1, (z - 31) / 67) * (6 * sin(2 * a + 0.008 * z) + 8 * sin(a + 0.013 * z))
      cloth.vertex(
        0.001 * rx * cos(a) * r,
        0.001 * ry * sin(a) * r,
        0.001 * (z + skew),
        shade * (0.916 + 2.25 * (radius + creases)) * (u === 0.75 ? 0.74 : 1),
        u * 10,
        (z + skew) / 32,
      )
      const segment = z < 100 ? 0 : z <= 260 ? 1 : 2
      const blend =
        segment === 0
          ? T.MathUtils.smoothstep(z, 38, 94)
          : segment === 1
            ? T.MathUtils.smoothstep(z, 210, 260)
            : T.MathUtils.smoothstep(z, 260, 310)
      indices.push(segment, segment + 1, 0, 0)
      weights.push(1 - blend, blend, 0, 0)
    },
    true,
  )
  const g = cloth.build()
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(indices, 4))
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
  return g
}

function bone(name: string, parent: T.Object3D) {
  const b = new T.Bone()
  b.name = name
  parent.add(b)
  return b
}

export function operatorCoat(left: T.Group, right: T.Group) {
  const root = new T.Group()
  root.name = 'Operator upper body'
  const chest = bone('Chest', root)
  const fabric = cotton()
  const body = new T.Mesh(jacket(), fabric)
  body.name = 'Lab coat'
  chest.add(body)
  const geometry = sleeve()
  const branches = [left, right].map((hand, i) => {
    const side = i ? 'Right' : 'Left'
    const clavicle = bone(side + ' clavicle', chest)
    const upper = bone(side + ' shoulder', clavicle)
    const lower = bone(side + ' elbow', upper)
    const wrist = bone(side + ' wrist', lower)
    wrist.add(hand)
    hand.position.set(0, 0, 0)
    hand.quaternion.identity()
    const forearm = bone(side + ' forearm fabric', lower)
    const hinge = bone(side + ' elbow fold', lower)
    const biceps = bone(side + ' upper fabric', upper)
    const mesh = new T.SkinnedMesh(geometry, fabric)
    mesh.name = side + ' sleeve'
    mesh.frustumCulled = false
    const bind = [0, 0.26, 0.26, 0.56].map((z) => new T.Matrix4().makeTranslation(0, 0, -z))
    mesh.bind(new T.Skeleton([wrist, forearm, hinge, biceps], bind), new T.Matrix4())
    root.add(mesh)

    // Parallel-transport the cuff's roll through both joints. A fixed
    // world up vector flips sleeves when the wearer raises a hand.
    const axis = new T.Vector3(),
      previous = new T.Vector3()
    const clavicleQ = new T.Quaternion(),
      upperQ = new T.Quaternion(),
      lowerQ = new T.Quaternion()
    const half = new T.Quaternion(), sleeveQ = new T.Quaternion()
    return (joints: ArmJoints, scale: number) => {
      const { shoulder, elbow, wrist: point, rotation } = joints
      previous.copy(zAxis).applyQuaternion(rotation)
      axis.subVectors(elbow, point)
      const lowerLength = axis.length()
      lowerQ.setFromUnitVectors(previous, axis.normalize()).multiply(rotation)
      previous.copy(axis)
      axis.subVectors(shoulder, elbow)
      const upperLength = axis.length()
      upperQ.setFromUnitVectors(previous, axis.normalize()).multiply(lowerQ)
      axis.subVectors(shoulder, chest.position)
      upper.position.set(0, 0, axis.length())
      clavicleQ.setFromUnitVectors(zAxis, axis.normalize())
      clavicle.quaternion.copy(chest.quaternion).invert().multiply(clavicleQ)
      upper.quaternion.copy(clavicleQ).invert().multiply(upperQ)
      lower.position.set(0, 0, -upperLength)
      lower.quaternion.copy(upperQ).invert().multiply(lowerQ)
      wrist.position.set(0, 0, -lowerLength)
      wrist.quaternion.copy(lowerQ).invert().multiply(rotation)
      // Scale only the garment and sleeve length. Every glove keeps
      // its original physical size and its calibrated fingertip position.
      // The glove bead ends 38 mm along the back of the hand. Run the
      // fabric from this seam to the elbow instead of blending two axes
      // pivoting at the wrist. A bent wrist then neither crushes the
      // fabric nor exposes a gap between the glove and the sleeve.
      const seam = 0.038
      previous.copy(zAxis).applyQuaternion(rotation)
      axis.subVectors(elbow, point).addScaledVector(previous, -seam)
      forearm.scale.set(scale, scale, axis.length() / (0.26 - seam))
      sleeveQ.setFromUnitVectors(previous, axis.normalize()).multiply(rotation)
      forearm.quaternion.copy(lowerQ).invert().multiply(sleeveQ)
      biceps.scale.set(scale, scale, upperLength / 0.3)
      hinge.scale.setScalar(scale)
      half.copy(sleeveQ).slerp(upperQ, 0.5)
      hinge.quaternion.copy(lowerQ).invert().multiply(half)
    }
  })
  function pose(centre: T.Vector3, yaw: number, scale: number, arms: readonly ArmJoints[], wearer?: OperatorPose) {
    chest.position.copy(centre)
    chest.rotation.set(0, yaw, 0)
    body.scale.setScalar(scale)
    // Keep the lower coat over the hips as the shoulders move over a
    // part. Only the garment pivots here. The arm chains and gaze stay
    // in their independently solved frames.
    const forward = wearer?.lean?.dot(wearer.forward) ?? 0
    const across = wearer?.lean?.dot(wearer.right) ?? 0
    body.rotation.set(
      T.MathUtils.clamp(-Math.atan2(forward, 0.46 * scale), -0.49, 0.17),
      wearer?.torsoTurn ?? 0,
      T.MathUtils.clamp(-Math.atan2(across, 0.46 * scale), -0.29, 0.29),
    )
    branches[0](arms[0], scale)
    branches[1](arms[1], scale)
    root.updateMatrixWorld(true)
  }
  return { root, pose }
}
