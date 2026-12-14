import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { layouts } from '../bench/layout'

// Static prop. Colour and silhouette follow Opentrons' Flex packing illustration
// (flex/images/parts-list/emergency-stop.svg). All dimensions are visual estimates.
type Point = [number, number, number]
export function makePendant(root: T.Group, port: Point) {
  const zone = layouts.lab.expansion!
  const x = zone.x - zone.w * 0.23
  const z = zone.z + 56
  const group = new T.Group()
  group.name = 'Emergency Stop Pendant'
  group.userData.owned = true
  root.add(group)

  function paint(
    name: string,
    color: number,
    shapes: T.BufferGeometry[],
    roughness = 0.44,
    metalness = 0.02,
  ) {
    const material = new T.MeshStandardMaterial({ color, roughness, metalness })
    const mesh = new T.Mesh(mergeGeometries(shapes.map((g) => (g.index ? g.toNonIndexed() : g))), material)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    mesh.layers.set(1)
    group.add(mesh)
  }
  const profile = (points: [number, number][]) =>
    new T.LatheGeometry(
      points.map(([r, y]) => new T.Vector2(r, y)),
      48,
    ).translate(x, 0, z)
  const plate = (width: number, height: number, y: number, radius: number) =>
    new RoundedBoxGeometry(width, height, width, 3, radius).translate(x, y, z)
  const flange = new T.Shape()
  flange.moveTo(22, 32)
  flange.quadraticCurveTo(22, 22, 32, 22)
  flange.lineTo(32, -22)
  flange.quadraticCurveTo(22, -22, 22, -32)
  flange.lineTo(-22, -32)
  flange.quadraticCurveTo(-22, -22, -32, -22)
  flange.lineTo(-32, 22)
  flange.quadraticCurveTo(-22, 22, -22, 32)
  flange.closePath()
  const lid = new T.ExtrudeGeometry(flange, { depth: 1.8, bevelEnabled: false }).rotateX(-Math.PI / 2)
  paint('Pendant · housing', 0xffd600, [
    plate(74, 62, 33, 5),
    lid.clone().translate(x, 63.2, z),
    profile([
      [17, 64],
      [17.4, 65],
      [16.4, 76],
      [16.1, 77],
      [0, 77],
    ]),
  ])
  paint(
    'Pendant · cap',
    0xe31e1e,
    [
      profile([
        [0, 76],
        [16, 76],
        [17.5, 77],
        [22.8, 95],
        [23, 96],
        [22, 101],
        [21, 102],
        [19, 102.6],
        [0, 102.8],
      ]),
    ],
    0.32,
  )
  const sleeve = (r: number, length: number, point: Point, end = r) =>
    new T.CylinderGeometry(end, r, length, 24).rotateX(-Math.PI / 2).translate(...point)
  const [px, py, pz] = port
  paint('Pendant · coupling', 0xaab3bc, [sleeve(7.3, 21, [px, py, pz - 10])], 0.35, 0.8)
  const path: Point[] = [
    [px, py, pz - 40],
    [px, py, pz - 60],
    [px + 12, 41, -691],
    [px + 80, 8, -697],
    [512, 4, -668],
    [754, 4, -660],
    [1003, 4, -594],
    [x - 48, 4, -465],
    [x + 18, 4, -273],
    [x - 5, 4, -76],
    [x, 13, z - 101],
    [x, 19, z - 58],
  ]
  const cord = new T.CatmullRomCurve3(path.map((p) => new T.Vector3(...p)))
  // Prevent Catmull-Rom overshoot as the lead settles onto the markings.
  const sample = cord.getPoint.bind(cord)
  cord.getPoint = (t, target) => {
    const p = sample(t, target)
    p.y = Math.max(3.7, p.y)
    return p
  }
  paint('Pendant · lead', 0x20262d, [
    plate(70, 2.6, 1.3, 1.1),
    new T.TubeGeometry(cord, 180, 2.9, 9),
    sleeve(7, 20, [x, 19, z - 43], 5),
    sleeve(5, 10, [x, 19, z - 56], 3.8),
    sleeve(6.5, 23, [px, py, pz - 31], 3.8),
    ...[4, 8, 19].map((d) => sleeve(7.65, 1.3, [px, py, pz - d])),
  ])
  paint('Pendant · top seam', 0x8b6600, [lid.scale(1.04, 0.48, 1.04).translate(x, 63.5, z)])
}
