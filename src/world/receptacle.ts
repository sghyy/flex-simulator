import * as T from 'three'

// Rounded rectangular sections, measured in mm from the foot. Follow the
// outside up, over the rolled edge and back down to the inside floor.
type Ring = [
  height: number,
  halfDepth: number,
  radius: number,
  normalDegrees: number,
  tint: number,
  alpha?: number,
]

function shell(rings: Ring[], closeBase: boolean) {
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  const steps = 8
  const count = 4 * (steps + 1)
  for (const [y, d, r, tilt, tint, alpha = 1] of rings) {
    const color = new T.Color(tint)
    const angle = T.MathUtils.degToRad(tilt)
    const radial = Math.cos(angle)
    const start = positions.length / 3
    for (let corner = 0; corner < 4; corner++) {
      const cx = (corner === 0 || corner === 3 ? 1 : -1) * (d + 38 - r)
      const cz = (corner < 2 ? 1 : -1) * (d - r)
      for (let i = 0; i <= steps; i++) {
        const theta = ((corner + i / steps) * Math.PI) / 2
        const x = Math.cos(theta),
          z = Math.sin(theta)
        positions.push((cx + r * x) / 1000, y / 1000, (cz + r * z) / 1000)
        normals.push(radial * x, Math.sin(angle), radial * z)
        colors.push(color.r, color.g, color.b, alpha)
      }
    }
    if (start) {
      for (let i = 0; i < count; i++) {
        const a = start + i,
          b = start + ((i + 1) % count)
        indices.push(a - count, a, b, a - count, b, b - count)
      }
    }
  }
  const last = positions.length / 3 - count
  for (let i = 1; i < count - 1; i++) {
    if (closeBase) indices.push(0, i, i + 1)
    indices.push(last, last + i + 1, last + i)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  geometry.setIndex(indices)
  return geometry
}

// Scene dressing only. The same bin stands on each room's own floor.
export function receptacle(): T.Group {
  const group = new T.Group()
  group.name = 'Open collection bin'
  // Rear lip at Z 367 mm, clear opening starts at 374 mm.
  group.position.set(0.1605, 0, 0.498)
  const body = shell(
    [
      [0, 96, 16, -90, 0x1c2225],
      [1, 98, 18, -35, 0x30383c],
      [8, 98, 18, 0, 0x363d42],
      [9, 99, 19, -80, 0x232a2f],
      [10, 102, 22, -65, 0x576164],
      [13, 105, 25, -26, 0x717c81],
      [19, 106, 26, -2, 0x788389],
      [606, 125, 31, -2, 0x818c91],
      [633, 126, 32, 0, 0x667174],
      [635, 126, 32, 0, 0x353d40],
      [635, 129, 35, -90, 0x252d31],
      [636, 130.5, 36.5, -38, 0x354045],
      [638, 131, 37, 0, 0x414b50],
      [660, 131, 37, 0, 0x414b50],
      [662.5, 130, 36, 45, 0x465054],
      [663.5, 127.5, 33.5, 90, 0x485257],
      [662.5, 125, 31, 135, 0x414b50],
      [660, 124, 30, 180, 0x323b41],
      [644, 124, 30, 180, 0x282f33],
      [637, 122, 28, 166, 0x1c2226],
      [530, 118, 27, 178, 0x171b1e],
      [30, 102, 22, 178, 0x0c0f11],
      [21, 99, 19, 135, 0x0a0c0d],
      [18, 90, 10, 90, 0x090b0d],
    ],
    true,
  )
  const bin = new T.Mesh(body, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.57 }))
  bin.receiveShadow = true
  // The rooms use baked floors. A short alpha falloff follows the foot and
  // stays within the footprint of the lip, including behind the bin.
  const contact = shell(
    [
      [0, 131, 51, 90, 0, 0],
      [0, 121, 41, 90, 0, 0.055],
      [0, 111, 31, 90, 0, 0.22],
      [0, 102, 22, 90, 0, 0.51],
      [0, 97, 17, 90, 0, 0.78],
    ],
    false,
  )
  const shadow = new T.Mesh(
    contact,
    new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    }),
  )
  shadow.position.y = 0.0007
  group.add(bin, shadow)
  return group
}
