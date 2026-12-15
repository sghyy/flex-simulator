import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { enamelFace, faceUV, finishMap, insertFinish } from './benchFinish.ts'

type Material = T.MeshStandardMaterial
type Rest = 'tray' | 'pad'
type Part = 'handle' | Rest
export type ToolDrawer = ReturnType<typeof createToolDrawer>

const stroke = 0.32
const barOffset = 0.041
const width = 0.585
const pullRadius = 0.008
const grip = 0.044
const paint = (color: number, roughness: number, metalness = 0) =>
  new T.MeshStandardMaterial({ color, roughness, metalness })

// Batch only rigid parts of the same assembly, material and motion. In
// particular the runners and slide must not be merged with the cabinet.
export function metalwork(parent: T.Group) {
  const batches = new Map<Material, T.BufferGeometry[]>()
  function block(m: Material, w: number, h: number, d: number, x: number, y: number, z: number, r = 0.002) {
    const g = r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d).toNonIndexed()
    const batch = batches.get(m) ?? []
    batch.push(g.translate(x, y, z))
    batches.set(m, batch)
    return g
  }
  function pull(m: Material, x: number, y: number, face: number, sign = 1) {
    for (const end of [-1, 1]) {
      block(m, 0.017, 0.023, 0.005, x + end * 0.128, y, face + 0.015 * sign)
      block(m, 0.013, 0.014, 0.024, x + end * 0.128, y, face + 0.028 * sign)
    }
    block(m, 0.274, 0.015, 2 * pullRadius, x, y, face + barOffset * sign, 0.005)
  }
  function finish() {
    for (const [material, pieces] of batches) {
      const mesh = new T.Mesh(mergeGeometries(pieces), material)
      mesh.receiveShadow = true
      parent.add(mesh)
      pieces.forEach((geometry) => geometry.dispose())
    }
    batches.clear()
  }
  return { block, pull, finish }
}

// Soft contact is confined to the supporting surface. A moving shadow
// follows the tray, and the tool's own contact is removed on lift.
function shade(parent: T.Group, w: number, d: number, x: number, y: number, z: number, opacity: number) {
  const geometry = new T.PlaneGeometry(w, d, 14, 8)
  const uv = geometry.attributes.uv
  const colors: number[] = []
  for (let i = 0; i < uv.count; i++) {
    const u = Math.abs(2 * uv.getX(i) - 1)
    const v = Math.abs(2 * uv.getY(i) - 1)
    colors.push(1, 1, 1, (1 - u ** 6) * (1 - v * v) * opacity)
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  const mesh = new T.Mesh(
    geometry.rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0x061017, transparent: true, vertexColors: true, depthWrite: false }),
  )
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

function rim(w: number, d: number, r: number, inset: number, depth: number) {
  const section = new T.Shape()
  function outline(path: T.Path, x: number, y: number, radius: number) {
    path.moveTo(x - radius, y)
    path.lineTo(-x + radius, y)
    path.quadraticCurveTo(-x, y, -x, y - radius)
    path.lineTo(-x, -y + radius)
    path.quadraticCurveTo(-x, -y, -x + radius, -y)
    path.lineTo(x - radius, -y)
    path.quadraticCurveTo(x, -y, x, -y + radius)
    path.lineTo(x, y - radius)
    path.quadraticCurveTo(x, y, x - radius, y)
  }
  outline(section, w / 2, d / 2, r)
  const hole = new T.Path()
  outline(hole, w / 2 - inset, d / 2 - inset, Math.max(0.001, r - inset))
  section.holes.push(hole)
  return new T.ExtrudeGeometry(section, {
    depth,
    bevelThickness: 0.00045,
    bevelSize: 0.0004,
    bevelSegments: 2,
    curveSegments: 6,
  }).rotateX(-Math.PI / 2)
}

// One etched graphic, reused on both silicone liners. No dependence on
// the display language or page fonts. The dimensions are millimetres.
function marking() {
  return finishMap(1040, 320, (c) => {
    c.scale(4, 4)
    c.translate(130, 40)
    c.fillStyle = '#1a3034'
    c.fillRect(-130, -40, 260, 80)
    c.fillStyle = '#2c4547'
    c.beginPath()
    c.roundRect(-124, -34, 248, 68, 6)
    c.fill()
    // Recessed dot texture in the silicone. Mipmaps integrate the dimples
    // at oblique angles without leaving a second translucent quad.
    c.fillStyle = '#294245'
    c.beginPath()
    for (let x = -120; x <= 120; x += 3)
      for (let y = -30; y <= 30; y += 3) {
        c.moveTo(x + 0.67, y)
        c.arc(x, y, 0.67, 0, Math.PI * 2)
      }
    c.fill()
    c.fillStyle = '#203639'
    c.strokeStyle = '#64878a'
    c.lineWidth = 0.86
    c.beginPath()
    c.roundRect(-95, -5.5, 73, 11, 4)
    c.roundRect(-18, -15.5, 114, 31, 12)
    c.fill()
    c.stroke()
    c.fillStyle = '#c1cfcf'
    c.font = 'bold 7px sans-serif'
    c.fillText('HEX  2.5', -94, -17)
    c.fillStyle = '#709e97'
    c.fillRect(-94, -13, 29, 1)
    c.beginPath()
    for (let i = 0; i <= 6; i++) {
      const a = (i * Math.PI) / 3
      c.lineTo(-109 + 6 * Math.cos(a), 6 * Math.sin(a))
    }
    c.stroke()
    c.fillStyle = '#4d6e70'
    for (const y of [-23, 23]) {
      for (let i = 0; i < 8; i++) c.fillRect(43 + i * 6, y - 1.2, 2.5, 2.4)
    }
  })
}

// A small enamel bin tag makes this drawer distinguishable even after the
// user turns off prompts. It sits in a metal carrier below the worktop.
function label(slide: T.Group) {
  if (typeof document === 'undefined') return
  const canvas = document.createElement('canvas')
  canvas.width = 440
  canvas.height = 144
  const c = canvas.getContext('2d')!
  c.fillStyle = '#204542'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.strokeStyle = '#89d4bf'
  c.lineWidth = 7
  c.beginPath()
  for (let i = 0; i <= 6; i++) {
    const a = (i * Math.PI) / 3
    c.lineTo(72 + 43 * Math.cos(a), 72 + 43 * Math.sin(a))
  }
  c.stroke()
  c.fillStyle = '#e0edeb'
  c.font = 'bold 61px sans-serif'
  c.fillText('HEX', 142, 94)
  c.fillStyle = '#b2e7d9'
  c.fillText('01', 325, 94)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  const tag = new T.Mesh(new T.PlaneGeometry(0.087, 0.028), new T.MeshStandardMaterial({ map }))
  tag.position.set(-0.215, -0.123, 0.0153)
  slide.add(tag)
}

function inside(color: number, roughness: number, metalness = 0) {
  const material = paint(color, roughness, metalness)
  // The tray moves under a fixed lip. Vary occlusion with distance from
  // the cupboard opening so it slides over the dividers, not with them.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying float exposureToRoom;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
       exposureToRoom=(modelMatrix*vec4(transformed,1.)).z;`,
      )
    shader.fragmentShader =
      'varying float exposureToRoom;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `outgoingLight *= .08 + .92 * smoothstep(.006, .239, exposureToRoom);
       #include <opaque_fragment>`,
      )
  }
  return material
}

function makeRest(parent: T.Group, name: Rest, centre: T.Vector3, ink: T.Texture | null) {
  const base = new T.Group()
  base.name = 'Hex ' + name
  base.position.copy(centre)
  parent.add(base)
  // Local origin is the tool axis. The handle's largest radius is 11.5 mm.
  const rubber = paint(ink ? 0xffffff : 0x223634, 0.72)
  rubber.map = ink
  const edge = paint(0x507b76, 0.58)
  const lip = new T.Mesh(rim(0.259, 0.079, 0.009, 0.003, 0.0017), edge)
  lip.position.y = -0.0116
  base.add(lip)
  const parts = metalwork(base)
  faceUV(parts.block(rubber, 0.26, 0.0045, 0.08, 0, -0.01375, 0), 'top')
  function stop(w: number, h: number, d: number, x: number, y: number, z: number) {
    const { uv } = parts.block(rubber, w, h, d, x, y, z).attributes
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0, 1)
  }
  // Two shallow ribs prevent rolling, with a broad cutout for the fingers.
  for (const side of [-1, 1]) {
    stop(0.026, 0.005, 0.005, -0.062, -0.0092, side * 0.007)
    stop(0.021, 0.005, 0.005, 0.071, -0.0092, side * 0.015)
  }
  stop(0.009, 0.01005, 0.01, -0.062, -0.006475, 0)
  stop(0.009, 0.0031, 0.012, -0.006, -0.00995, 0)
  parts.finish()
  const handle = shade(base, 0.119, 0.036, 0.039, -0.01118, 0.001, 0.67)
  const shaft = shade(base, 0.096, 0.012, -0.052, -0.01118, 0.001, 0.55)
  return {
    grip: () => base.localToWorld(new T.Vector3(grip, 0, 0)),
    edge,
    occupied(value: boolean) {
      handle.visible = shaft.visible = value
    },
  }
}

export function createToolDrawer(x: number, face: number, steel: Material, enamel: Material) {
  const root = new T.Group()
  root.name = 'Tool drawer and work mat'
  const slide = new T.Group()
  slide.name = 'Tool drawer'
  root.add(slide)
  const bar = steel.clone()
  const well = inside(0x364748, 0.58)
  const liner = inside(0x657976, 0.68)
  liner.map = insertFinish()
  const inner = inside(0xabb7b6, 0.44, 0.13)
  const parts = metalwork(slide)
  enamelFace(parts.block(enamel, width, 0.19, 0.025, 0, -0.18, 0, 0.003), false, 1)
  parts.pull(bar, 0, -0.123, 0)
  parts.block(steel, 0.093, 0.034, 0.0025, -0.215, -0.123, 0.01375)
  label(slide)
  parts.block(inner, 0.532, 0.009, 0.45, 0, -0.238, -0.2375)
  parts.block(inner, 0.532, 0.121, 0.008, 0, -0.173, -0.4585)
  for (const side of [-1, 1]) {
    parts.block(inner, 0.009, 0.121, 0.446, side * 0.262, -0.173, -0.2355)
    parts.block(steel, 0.008, 0.029, 0.413, side * 0.27, -0.208, -0.237)
    parts.block(well, 0.002, 0.009, 0.407, side * 0.274, -0.208, -0.237)
    for (const z of [-0.082, -0.193, -0.351])
      parts.block(steel, 0.002, 0.005, 0.005, side * 0.275, -0.208, z)
  }
  parts.block(well, 0.514, 0.072, 0.44, 0, -0.1975, -0.234)
  faceUV(parts.block(liner, 0.507, 0.0045, 0.432, 0, -0.15925, -0.234), 'top')
  function rib(w: number, x: number, z: number) {
    const { uv } = parts.block(liner, w, 0.002, 0.004, x, -0.154, z).attributes
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.88)
  }
  for (const side of [-1, 1]) {
    parts.block(inner, 0.006, 0.027, 0.425, side * 0.156, -0.144, -0.234)
    parts.block(inner, 0.098, 0.027, 0.006, side * 0.208, -0.144, -0.19)
    parts.block(well, 0.087, 0.002, 0.149, side * 0.207, -0.156, -0.1)
    for (let i = 0; i < 10; i++) rib(0.069, side * 0.207, -0.037 - i * 0.014)
  }
  parts.block(inner, 0.306, 0.027, 0.006, 0, -0.144, -0.19)
  parts.block(inner, 0.306, 0.027, 0.006, 0, -0.144, -0.302)
  parts.block(well, 0.292, 0.002, 0.093, 0, -0.156, -0.246)
  for (let i = 0; i < 5; i++) rib(0.274, 0, -0.218 - i * 0.014)
  parts.finish()
  const ink = marking()
  const tray = makeRest(slide, 'tray', new T.Vector3(0, -0.141, -0.1), ink)
  const pad = makeRest(root, 'pad', new T.Vector3(-0.797, 0.016, 0.235), ink)
  shade(root, 0.298, 0.106, -0.797, 0.00033, 0.235, 0.48)
  shade(slide, 0.294, 0.118, 0, -0.1568, -0.1, 0.52)
  let openness = 0
  function setOpen(t: number) {
    openness = Number.isFinite(t) ? T.MathUtils.clamp(t, 0, 1) : 0
    slide.position.set(x, 0, face + stroke * openness)
  }
  function highlight(kind: Part | undefined) {
    for (const [name, material] of [
      ['handle', bar],
      ['tray', tray.edge],
      ['pad', pad.edge],
    ] as const) {
      material.emissive.setHex(name === kind ? 0x3ce3c3 : 0)
      material.emissiveIntensity = name === kind ? 0.78 : 0
    }
  }
  function setTool(where: Rest | undefined) {
    tray.occupied(where === 'tray')
    pad.occupied(where === 'pad')
  }
  setOpen(0)
  setTool('tray')
  return {
    root,
    setOpen,
    highlight,
    setTool,
    handle: () => slide.localToWorld(new T.Vector3(0, -0.123, barOffset)),
    tray: tray.grip,
    pad: pad.grip,
    get openness() {
      return openness
    },
    get clearance() {
      const centre = slide.localToWorld(new T.Vector3())
      return {
        left: centre.x - width / 2,
        right: centre.x + width / 2,
        back: centre.z - openness * stroke,
        front: centre.z + barOffset + pullRadius,
      }
    },
  }
}
