import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// Temporary objects own their geometry and paint. They never refer to the
// assembly's shared finish atlas. All tooling below is authored in millimetres.
function paint(color: number, roughness: number, metalness = 0) {
  return new T.MeshStandardMaterial({ color, roughness, metalness })
}

function part(group: T.Group, geometry: T.BufferGeometry, material: T.Material) {
  const mesh = new T.Mesh(geometry, material)
  mesh.layers.set(1)
  mesh.castShadow = mesh.receiveShadow = true
  group.add(mesh)
  return mesh
}

function millimetres(name: string) {
  const group = new T.Group()
  group.name = name
  group.scale.setScalar(0.001)
  return group
}

// The tip is the local origin. Align the hexagon's first corner with +X
// like the deck GLB. The other dimensions approximate the photographed tool.
export function hexDriver() {
  const driver = millimetres('Install.HexDriver')
  const chrome = paint(0xd0d5db, 0.29, 0.86)
  const red = paint(0xdf2f20, 0.35)
  const black = paint(0x242426, 0.66)
  const radius = 2.5 / Math.sqrt(3)
  const shaft = new T.CylinderGeometry(radius, radius, 75, 6, 1, false, Math.PI / 2).toNonIndexed()
  shaft.computeVertexNormals()
  part(driver, shaft, chrome).position.y = 37.5

  function turn(mat: T.Material, profile: [number, number][], lobes = 0) {
    const shape = new T.LatheGeometry(
      profile.map(([r, y]) => new T.Vector2(r, y)),
      60,
    )
    if (lobes) {
      const xyz = shape.getAttribute('position')
      for (let n = 0; n < xyz.count; n++) {
        const x = xyz.getX(n),
          z = xyz.getZ(n)
        const k = 1 - lobes * (1 + Math.cos(6 * Math.atan2(z, x)))
        xyz.setXYZ(n, x * k, xyz.getY(n), z * k)
      }
      shape.computeVertexNormals()
    }
    part(driver, shape, mat)
  }
  turn(chrome, [
    [0, 74.7],
    [1.9, 74.7],
    [2, 75.6],
    [0, 75.6],
  ])
  turn(
    red,
    [
      [0, 75],
      [5.85, 75],
      [6.2, 75.2],
      [6.4, 75.6],
      [6.4, 79.9],
      [6.55, 80.7],
      [7.7, 81.4],
      [8.15, 81.9],
      [8.24, 82.5],
      [8.2, 84.6],
      [7.95, 86.8],
      [7.14, 91.5],
      [6.75, 95],
      [6.5, 100],
      [6.44, 106.7],
      [6.32, 107.4],
      [0, 107.4],
    ],
    0.014,
  )
  turn(
    black,
    [
      [0, 107.2],
      [6.22, 107.2],
      [6.36, 107.3],
      [6.44, 107.5],
      [6.55, 114],
      [6.97, 121],
      [7.66, 127],
      [8.61, 132],
      [9.92, 138],
      [10.89, 144.2],
      [11.4, 150],
      [11.5, 155],
      [11.26, 161.5],
      [10.78, 165.5],
      [10, 169.7],
      [8.83, 173],
      [7.5, 175.1],
      [6.1, 176],
      [0, 176],
    ],
    0.009,
  )
  turn(red, [
    [0, 175.7],
    [6.42, 175.7],
    [6.1, 176.5],
    [5.2, 177.6],
    [3.65, 178.5],
    [1.8, 178.9],
    [0, 179],
  ])

  // A small side badge and inset stripes make the direction of rotation
  // visible even when only the handle is in view.
  const badge = new T.CylinderGeometry(3.25, 3.25, 0.5, 6)
  part(driver, badge, red).position.set(0, 169, 9.96)
  badge.rotateX(Math.PI / 2 - 0.26)
  for (let i = 0; i < 3; i++) {
    const stripe = new RoundedBoxGeometry(5.9 - i * 0.65, 1.72, 0.58, 2, 0.27)
    const marker = part(driver, stripe, red)
    marker.position.set(0, 144 + i * 3, [10.56, 10.9, 11.06][i])
    marker.rotation.z = -0.22
  }
  return driver
}

// Flexible sleeve and short cable run. The final points remain under the
// deck. Only update vertices as the plug moves, never reallocate GPU buffers.
function lead(group: T.Group, power: boolean) {
  const segments = 32,
    sides = 10
  const points = Array.from({ length: 7 }, () => new T.Vector3())
  const curve = new T.CatmullRomCurve3(points)
  const tube = new T.BufferGeometry()
  const size = (segments + 1) * sides * 3
  const positions = new T.BufferAttribute(new Float32Array(size), 3).setUsage(T.DynamicDrawUsage)
  const normals = new T.BufferAttribute(new Float32Array(size), 3).setUsage(T.DynamicDrawUsage)
  tube.setAttribute('position', positions)
  tube.setAttribute('normal', normals)
  const faces: number[] = []
  for (let row = 0; row < segments; row++) {
    for (let corner = 0; corner < sides; corner++) {
      const a = row * sides + corner
      const b = row * sides + ((corner + 1) % sides)
      faces.push(a, b, a + sides, b, b + sides, a + sides)
    }
  }
  tube.setIndex(faces)
  const cable = part(group, tube, paint(power ? 0x30363d : 0x3c4c5b, 0.47))
  cable.frustumCulled = false
  const center = new T.Vector3(),
    tangent = new T.Vector3()
  const radius = power ? 3.1 : 2.2
  return (plug: T.Group, z: number) => {
    points[0].set(-17.8, 0, 0).applyQuaternion(plug.quaternion).add(plug.position)
    points[1].set(-23, 0, 0).applyQuaternion(plug.quaternion).add(plug.position)
    const start = points[1]
    // Two guides keep the sleeve in the narrow gap between the departing
    // tray and the deck frame. Bend outwards only once clear of that gap.
    const bend = T.MathUtils.smoothstep(start.y, 17, 54)
    points[2].set(T.MathUtils.lerp(-85, start.x - 4, bend), start.y - 9, z)
    points[3].set(-85, Math.min(start.y - 15, 5), z)
    points[4].set(-85, Math.min(start.y - 25, -19), z)
    points[5].set(-93, Math.min(start.y - 35, -54), z)
    points[6].set(-184, -66, z)
    for (let row = 0; row <= segments; row++) {
      const t = row / segments
      curve.getPoint(t, center)
      curve.getTangent(t, tangent)
      for (let k = 0; k < sides; k++) {
        const angle = (2 * Math.PI * k) / sides
        const dx = -tangent.y * Math.cos(angle),
          dy = tangent.x * Math.cos(angle),
          dz = Math.sin(angle)
        const i = row * sides + k
        positions.setXYZ(i, center.x + dx * radius, center.y + dy * radius, center.z + dz * radius)
        normals.setXYZ(i, dx, dy, dz)
      }
    }
    positions.needsUpdate = normals.needsUpdate = true
  }
}

type PlugPose = {
  offset: number
  elevation: number
  angle: number
  // The two-slot carrier rolls about X. Its renderer supplies the transformed
  // port centre in millimetres in the cable frame, including the new Z.
  socket?: T.Vector3
  roll?: number
}

export function modulePlug(power: boolean, model: 'temperature' | 'shaker' | 'cycler' = 'temperature') {
  const root = millimetres(power ? 'Install.DIN' : 'Install.USB-B')
  const plug = new T.Group()
  root.add(plug)
  const steel = paint(0xb5bfc5, 0.31, 0.82)
  const polymer = paint(0x242a32, 0.43)
  const boot = paint(0x161a21, 0.6)
  function ring(start: number, end: number, r: number, material: T.Material, endR = r) {
    const geo = new T.CylinderGeometry(endR, r, end - start, 24).rotateZ(-Math.PI / 2)
    part(plug, geo, material).position.x = (start + end) / 2
  }
  if (power) {
    const size = model === 'cycler' ? 1.5 : model === 'shaker' ? 0.89 : 1
    ring(-3, 1.2, 6.15 * size, steel)
    ring(-15, -2.6, 6.95 * size, polymer, 7.15 * size)
    ring(-5.1, -4.2, 7.3 * size, boot)
    part(plug, new RoundedBoxGeometry(4.5, 0.6, 2.25, 1, 0.2), paint(0xce4437, 0.33)).position.set(
      -9,
      7 * size,
      0,
    )
  } else {
    part(plug, new RoundedBoxGeometry(5, 8.9, 9.6, 1, 0.6), steel).position.x = -1
    part(plug, new RoundedBoxGeometry(13, 11, 12, 2, 1.9), polymer).position.x = -9
  }
  ring(-21, -14, 3.6, boot, 5.2)
  for (const x of [-20, -18, -16]) ring(x, x + 1, 4.15 + 0.22 * (x + 20), polymer)
  const update = lead(root, power)
  // Socket centres measured on the left GLB, in the same local frame as
  // benchPower. The right-hand mount turns the entire assembly 180 degrees.
  const [x, y, z] =
    model === 'shaker'
      ? power
        ? [-16.5, -24.6, -12.85]
        : [-16, -25.2, -69.8]
      : power
        ? [-62, -50.3, -14.6]
        : [-63, -50.2, -73.7]
  const smooth = T.MathUtils.smoothstep
  return {
    root,
    sample(t: number, { offset, elevation, angle, socket, roll = 0 }: PlugPose) {
      // Follow the tilted socket in the rigid carrier frame. Keep the free
      // end and the two bend guides in the stationary frame of the opening.
      const c = Math.cos(angle),
        s = Math.sin(angle)
      const socketX = socket?.x ?? offset + x * c - y * s
      const socketY = socket?.y ?? elevation + x * s + y * c
      const socketZ = socket?.z ?? z
      root.visible = t > 0 && socketY > (model === 'shaker' ? -20 : -29)
      if (!root.visible) return
      const emerge = smooth(t, 0, 0.53),
        orient = smooth(t, 0.31, 0.58)
      const clearTray = smooth(t, 0.21, 0.36)
      const insert = smooth(t, 0.6, 0.96)
      const advance = model === 'cycler' ? 28 : 37
      const liftClearance = model === 'temperature' ? 18 * (1 - clearTray) : 0
      plug.position.set(
        socketX - advance * (1 - insert) + liftClearance,
        (socketY + 17) * emerge - 17,
        socketZ,
      )
      plug.rotation.set(roll, 0, angle + ((1 - orient) * Math.PI) / 2)
      update(plug, socketZ)
    },
  }
}
