import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { bytes, unpack } from './assets'
import { layouts, shelfHeight } from '../bench/layout'

export type XYZ = [number, number, number]

// Bench-local millimetres. Index 0 is the bottom socket on either bank.
export function usbSocket(sign: number, index: number): XYZ {
  return [sign > 0 ? 432 : -431.6, 156.4 + 15.4 * index, -308]
}

// The archived hub is in metres, including the physical I/O anchor nodes. Flatten
// coincident static subassemblies by material once, preserving printed labels.
let hubTemplate: Promise<T.Group> | undefined
async function loadHub() {
  const embedded = document.getElementById('asset-mod-hub')
  const data = await (embedded ? unpack(embedded) : bytes('mod-hub.glb'))
  const source = (await new GLTFLoader().parseAsync(data, '')).scene
  source.updateMatrixWorld(true)
  const hub = new T.Group()
  hub.name = 'Stacker power and data hub'
  const meshes = new Map<T.Material, T.BufferGeometry[]>()
  source.traverse((node) => {
    if (node.name.endsWith('_ANCHOR')) {
      const socket = new T.Object3D()
      socket.name = node.name
      node.getWorldPosition(socket.position).multiplyScalar(1000)
      hub.add(socket)
    }
    if (!(node instanceof T.Mesh)) return
    const material = node.material as T.MeshStandardMaterial
    if (material.transparent) material.depthWrite = false
    if (material.name.includes('LUMINOUS_CORE')) {
      material.emissive.set(0x5bcbb4)
      material.emissiveIntensity = 0.7
    }
    const g = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone()
    for (const key in g.attributes) if (!['position', 'normal', 'uv'].includes(key)) g.deleteAttribute(key)
    if (!g.hasAttribute('normal')) g.computeVertexNormals()
    if (!g.hasAttribute('uv'))
      g.setAttribute('uv', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2))
    g.applyMatrix4(node.matrixWorld).scale(1000, 1000, 1000)
    if (!meshes.has(material)) meshes.set(material, [])
    meshes.get(material)!.push(g)
  })
  for (const [mat, gs] of meshes) {
    const mesh = new T.Mesh(mergeGeometries(gs), mat)
    mesh.castShadow = mesh.receiveShadow = !mat.transparent
    hub.add(mesh)
  }
  return hub
}

export function sharedHub() {
  hubTemplate ??= loadHub().catch((error) => {
    hubTemplate = undefined
    throw error
  })
  return hubTemplate
}

// Finned overmould from the Temperature Module and Heater-Shaker parts illustrations.
// Each rib wraps continuously over the rounded corners into both sidewalls.
function fluting(length: number, depth: number, height: number) {
  const points: number[] = [],
    faces: number[] = []
  const n = Math.round(length / 3.15)
  const pitch = length / n
  const stride = 20
  function crossSection(x: number, rise: number) {
    const start = points.length / 3
    for (let corner = 0; corner < 4; corner++) {
      const y = (corner < 2 ? 1 : -1) * (height / 2 - 3)
      const z = (corner === 0 || corner === 3 ? 1 : -1) * (depth / 2 - 3)
      for (let i = 0; i < 5; i++) {
        const theta = ((corner + i / 4) * Math.PI) / 2
        points.push(x, y + (3 + rise) * Math.sin(theta), z + (3 + rise) * Math.cos(theta))
      }
    }
    if (!start) return
    for (let i = 0; i < stride; i++) {
      const a = start + i,
        b = start + ((i + 1) % stride)
      faces.push(a - stride, a, b, b, b - stride, a - stride)
    }
  }
  for (let i = 0; i < n; i++) {
    const x = i * pitch - length / 2
    crossSection(x, -0.35)
    crossSection(x + 0.4, 0.6)
    crossSection(x + pitch - 0.6, 0.6)
  }
  crossSection(length / 2, -0.35)
  const shape = new T.BufferGeometry()
  shape.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  shape.setIndex(faces)
  shape.computeVertexNormals()
  return shape
}

const finish = {
  frame: [0x444c55, 0.32, 0.68],
  case: [0x31373d, 0.46, 0.15],
  ribs: [0x383f46, 0.5, 0.18],
  plug: [0x22272e, 0.48, 0.08],
  guide: [0x22272e, 0.48, 0.08],
  liner: [0x10151a, 0.73, 0],
  ac: [0x191e24, 0.51, 0.03],
  dc: [0x30363d, 0.48, 0.02],
  data: [0x3c4c5b, 0.45, 0.02],
  rubber: [0x10151a, 0.73, 0],
  steel: [0xb5bfc5, 0.33, 0.8],
  red: [0xc93725, 0.43, 0.1],
  led: [0x7febce, 0.35, 0],
} as const
type Surface = keyof typeof finish

export function dressing() {
  const pieces = new Map<Surface, T.BufferGeometry[]>()
  const rotation = new T.Quaternion()
  // The worktop uses baked illumination, so short-range contact shading must
  // move with the props instead of being burned into either room's atlas.
  const contactXYZ: number[] = [],
    contactTint: number[] = [],
    contactFaces: number[] = []
  function shade(x: number, z: number, alpha: number) {
    contactXYZ.push(x, 1.05, z)
    contactTint.push(0.008, 0.011, 0.014, alpha)
  }
  function link(a: number, b: number, stride: number) {
    contactFaces.push(a, b, b - stride, b - stride, a - stride, a)
  }
  function footprint(x: number, z: number, halfW: number, halfD: number) {
    const start = contactXYZ.length / 3
    for (const [margin, a] of [
      [-6, 0.62],
      [-1, 0.4],
      [3, 0.16],
      [9, 0],
    ]) {
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) shade(x + sx * (halfW + margin), z + sx * sz * (halfD + margin), a)
      const i = contactXYZ.length / 3 - 4
      if (i > start) for (let j = 0; j < 4; j++) link(i + j, i + ((j + 1) % 4), 4)
    }
    contactFaces.push(start, start + 1, start + 2, start + 2, start + 3, start)
  }
  function add(surface: Surface, g: T.BufferGeometry, at: XYZ, axis?: XYZ) {
    if (axis) g.applyQuaternion(rotation.setFromUnitVectors(new T.Vector3(1, 0, 0), new T.Vector3(...axis)))
    g.translate(...at)
    g.deleteAttribute('uv')
    if (!pieces.has(surface)) pieces.set(surface, [])
    pieces.get(surface)!.push(g.index ? g.toNonIndexed() : g)
  }
  function box(surface: Surface, at: XYZ, dim: XYZ, radius = 0, axis?: XYZ) {
    add(surface, radius ? new RoundedBoxGeometry(...dim, 1, radius) : new T.BoxGeometry(...dim), at, axis)
  }
  function round(surface: Surface, at: XYZ, radius: number, width: number, axis: XYZ, end = radius) {
    add(surface, new T.CylinderGeometry(end, radius, width, 18).rotateZ(-Math.PI / 2), at, axis)
  }
  function cable(surface: 'ac' | 'dc' | 'data', radius: number, path: XYZ[]) {
    const spline = new T.CatmullRomCurve3(path.map((p) => new T.Vector3(...p)))
    const segments = Math.max(30, Math.min(180, Math.ceil(spline.getLength() / 8)))
    // Keep the insulation above the tabletop, including the tail of a drooping curve.
    const sample = spline.getPoint.bind(spline)
    spline.getPoint = (t, target) => {
      const p = sample(t, target)
      p.y = Math.max(radius + 0.8, p.y)
      return p
    }
    const start = contactXYZ.length / 3
    for (let i = 0; i <= segments; i++) {
      const t = i / segments,
        p = spline.getPointAt(t),
        d = spline.getTangentAt(t)
      const strength = 0.58 * Math.max(0, 1 - (p.y - radius) / 18) ** 2
      const width = radius + Math.min(6, 2 + p.y * 0.42)
      const index = contactXYZ.length / 3
      for (const edge of [-1, 0, 1])
        shade(p.x + edge * width * d.z, p.z - edge * width * d.x, edge === 0 ? strength : 0)
      if (index > start) {
        link(index, index + 1, 3)
        link(index + 1, index + 2, 3)
      }
    }
    add(surface, new T.TubeGeometry(spline, segments, radius, 9, false), [0, 0, 0])
  }
  function plug(type: 'iec' | 'din' | 'usb' | 'usbA' | 's' | 'aux', at: XYZ, axis: XYZ) {
    const p = (d: number): XYZ => [at[0] + d * axis[0], at[1] + d * axis[1], at[2] + d * axis[2]]
    const usb = type === 'usb' || type === 'usbA',
      iec = type === 'iec',
      metal = type === 's' || type === 'aux'
    if (metal) {
      round('steel', p(10), 7.3, 21, axis)
      for (const d of [4, 7, 19]) round('plug', p(d), 7.5, 1.1, axis)
      round('plug', p(25), 6.3, 9, axis, 4.7)
      if (type === 's') {
        const [x, y, z] = p(11)
        box('red', [x, y + 7.2, z], [6, 0.8, 3], 0.25, axis)
      }
    } else {
      if (iec) box('rubber', p(1), [3.4, 23, 32], 2, axis)
      else if (type === 'usbA') box('steel', p(1), [6, 5, 12], 0.45, axis)
      else if (usb) box('steel', p(1), [5, 9, 10], 0.6, axis)
      else round('steel', p(2), 6.5, 6, axis)
      box(
        'plug',
        p(13),
        iec ? [24, 19, 27] : type === 'usbA' ? [21, 8.6, 15] : usb ? [21, 11, 12] : [21, 15, 16],
        2.1,
        axis,
      )
      box('case', p(23), iec ? [8, 17, 20] : [7, 10, 11], 1.8, axis)
    }
    const r = iec ? 7.2 : usb ? 4.2 : 5.2
    round('rubber', p(34), r, 18, axis, r * 0.68)
    for (const d of [28, 32, 36, 40]) round('plug', p(d), r * (1.04 - (d - 28) * 0.02), 1.9, axis)
    return p(42)
  }
  function feed(x: number, z: number) {
    const up: XYZ = [0, 1, 0]
    round('steel', [x, 1.6, z], 35, 3, up, 33)
    round('plug', [x, 3.4, z], 31, 1.6, up)
    round('rubber', [x, 4.3, z], 23, 0.5, up)
  }
  // Four feet span the lower row without resting on the supplies. Only needed
  // when at least one right-side module occupies the raised row.
  function shelf() {
    const { x, z } = layouts.show.cables
    const top = shelfHeight
    for (const side of [-1, 1]) {
      const sx = x + side * 194
      for (const end of [-1, 1]) {
        const sz = z + end * 68
        footprint(sx, sz, 8, 12)
        box('rubber', [sx, 1.6, sz], [14, 3.2, 22], 1.6)
        box('frame', [sx, (top - 1) / 2, sz], [9, top - 7, 17], 2)
      }
      box('frame', [sx, top - 5, z], [10, 10, 173], 2)
    }
    box('frame', [x, top - 2.5, z], [400, 5, 194], 2)
    for (const lip of [-1, 1]) box('steel', [x, top - 2.5, z + 96.5 * lip], [396, 1.5, 2], 0.7)
  }
  function supply(x: number, z: number, base: number, show: boolean, cycler: boolean) {
    const half = cycler ? 110 : 92,
      w = cycler ? 85 : 76,
      h = cycler ? 53 : 42
    const dir: XYZ = show ? [0, 0, 1] : [1, 0, 0]
    const pos = (u: number, y: number, v = 0): XYZ => [
      x + u * dir[0] - v * dir[2],
      base + y,
      z + u * dir[2] + v * dir[0],
    ]
    const mid = 2 + h / 2
    if (!base) footprint(x, z, show ? w / 2 : half, show ? half : w / 2)
    box('case', pos(0, mid), [half * 2, h, w], 4, dir)
    add('ribs', fluting(half * 1.36, w, h), pos(0, mid), dir)
    for (const a of [-1, 1])
      for (const b of [-1, 1]) round('rubber', pos(a * (half - 14), 1.2, b * (w / 2 - 10)), 5, 2.4, [0, 1, 0])
    box('rubber', pos(half - 15, 2 + h, 22), [7, 1, 3.7], 0.4, dir)
    box('led', pos(half - 15, 2.6 + h, 22), [5.6, 0.5, 2.7], 0.2, dir)
    round('plug', pos(half + 7, mid, 19), 7, 15, dir, 5)
    return { ac: plug('iec', pos(-half, mid), [-dir[0], 0, -dir[2]]), dc: pos(half + 12, mid, 19) }
  }
  function bake(parent: T.Group) {
    const group = new T.Group()
    group.name = 'Bench cable assemblies'
    group.userData.owned = true
    for (const [key, geometry] of pieces) {
      const [color, roughness, metalness] = finish[key]
      const mat = new T.MeshStandardMaterial({ color, roughness, metalness })
      if (key === 'led') {
        mat.emissive.set(0x3ebf98)
        mat.emissiveIntensity = 0.65
      }
      const mesh = new T.Mesh(mergeGeometries(geometry), mat)
      mesh.name = 'Cable assembly · ' + key
      mesh.castShadow = mesh.receiveShadow = true
      // The mating plugs and fine ribbing do not need a full reflected pass.
      mesh.layers.set(1)
      group.add(mesh)
    }
    if (contactXYZ.length) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(contactXYZ, 3))
      g.setAttribute('color', new T.Float32BufferAttribute(contactTint, 4))
      g.setIndex(contactFaces)
      const shadeMat = new T.MeshBasicMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
      })
      shadeMat.forceSinglePass = true
      const shadow = new T.Mesh(g, shadeMat)
      shadow.name = 'Bench prop contact'
      shadow.layers.set(1)
      group.add(shadow)
    }
    parent.add(group)
  }
  // R6.21 side USB-A banks, measured at the four enclosure metal rims.
  function sideUSB(sign: number, index: number) {
    return plug('usbA', usbSocket(sign, index), [sign, 0, 0])
  }
  function guide(sign: number) {
    box('guide', [sign * 435, 91, -307], [4, 26, 53], 2)
    box('liner', [sign * 437, 91, -307], [2, 22, 49], 1)
  }
  return { cable, feed, plug, supply, shelf, bake, sideUSB, guide, footprint }
}
