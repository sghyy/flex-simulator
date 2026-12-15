import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { finishMap } from './benchFinish.ts'

// A small line drawing under the wall cabinet. These are illustrative
// elevations on the notice board, not installation instructions or a UI.
function drawing() {
  return finishMap(800, 512, (c) => {
    c.translate(32, 0)
    c.fillStyle = '#284451'
    c.fillRect(0, 0, 768, 512)
    c.fillStyle = '#34525f'
    for (let i = 16; i < 768; i += 24) c.fillRect(i, 0, 1, 512)
    for (let i = 16; i < 512; i += 24) c.fillRect(0, i, 768, 1)
    c.fillStyle = '#d2e9df'
    c.font = 'bold 31px sans-serif'
    c.fillText('FLEX', 39, 65)
    c.fillRect(40, 83, 688, 2)
    c.fillRect(40, 464, 688, 2)
    c.strokeStyle = '#ddede9'
    c.lineWidth = 4
    for (const [x, w] of [[69, 303], [446, 248]]) {
      c.strokeRect(x, 128, w, 298)
      c.strokeRect(x + 16, 145, w - 32, 254)
      c.fillRect(x + 21, 427, 43, 10)
      c.fillRect(x + w - 64, 427, 43, 10)
    }
    c.strokeRect(103, 158, 230, 208)
    c.strokeRect(465, 183, 206, 148)
    c.strokeRect(266, 206, 92, 58)
    c.strokeRect(438, 206, 12, 58)
    c.lineWidth = 2
    c.strokeRect(275, 215, 74, 40)
    c.strokeRect(124, 351, 192, 31)
    c.fillStyle = '#86d5ca'
    c.fillRect(168, 135, 103, 5)
    c.fillRect(684, 39, 44, 24)
    c.fillRect(651, 39, 24, 24)
  })
}

// Static fittings use the room's local metre coordinates. One batch for
// all colours; no additional light, shadow pass or interactive item.
export function labFittings() {
  const parts: T.BufferGeometry[] = []
  function piece(g: T.BufferGeometry, tint: number, x: number, y: number, z: number, print = false) {
    const { uv, normal } = g.attributes
    const rgb = new T.Color(tint)
    const colors = new Float32Array(uv.count * 3)
    for (let i = 0; i < uv.count; i++) {
      if (print && normal.getZ(i) > 0) uv.setX(i, (32.5 + uv.getX(i) * 767) / 800)
      else uv.setXY(i, 0, 1)
      const bounce = 0.83 + 0.21 * normal.getY(i)
      colors[3 * i] = rgb.r * bounce
      colors[3 * i + 1] = rgb.g * bounce
      colors[3 * i + 2] = rgb.b * bounce
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    parts.push(g.translate(x, y, z))
  }
  function block(color: number, x: number, y: number, z: number, w: number, h: number, d: number, r = 0) {
    const geometry = r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d).toNonIndexed()
    piece(geometry, color, x, y, z)
  }
  const ink = 0x23353d, paper = 0xeee7d9, aluminium = 0x99a7aa

  // Magnetic print rail and two satin spring clips on the back panel.
  block(0x455963, -2.5, 0.572, -3.431, 0.462, 0.31, 0.009, 0.003)
  piece(new T.BoxGeometry(0.436, 0.289, 0.001).toNonIndexed(), 0xfffffa, -2.5, 0.572, -3.426, true)
  block(aluminium, -2.5, 0.734, -3.425, 0.511, 0.019, 0.021, 0.004)
  for (const x of [-2.659, -2.341]) {
    block(ink, x, 0.718, -3.414, 0.028, 0.036, 0.012, 0.002)
    block(aluminium, x, 0.724, -3.407, 0.021, 0.014, 0.005)
  }

  // Closed notebooks and a recessed pen cup, kept clear of the island.
  for (const [i, cover] of [0x234d5c, 0x467877, 0x354552].entries()) {
    const x = -1.972 + 0.011 * i
    const y = 0.0045 + 0.025 * i
    for (const dy of [0, 0.022]) block(cover, x, y + dy, -3.08, 0.233, 0.003, 0.303, 0.001)
    block(paper, x, y + 0.011, -3.08, 0.224, 0.019, 0.295)
    block(cover, x - 0.113, y + 0.011, -3.08, 0.007, 0.023, 0.302, 0.003)
    block(0xdda467, x + 0.025 * i, y + 0.011, -2.926, 0.011, 0.001, 0.018)
  }
  const cup = new T.CylinderGeometry(0.043, 0.039, 0.106, 24)
  piece(cup.toNonIndexed(), aluminium, -1.733, 0.056, -3.149)
  piece(new T.CylinderGeometry(0.039, 0.039, 0.002, 24).toNonIndexed(), ink, -1.733, 0.109, -3.149)
  for (let i = 0; i < 4; i++) {
    const length = 0.074 - i * 0.008
    const pen = new T.CylinderGeometry(0.006, 0.006, length, 10).rotateZ((1.5 - i) * 0.185)
    piece(pen.toNonIndexed(), [ink, paper, 0x2c7874, 0xd38b4d][i], -1.767 + i * 0.022, 0.1 + length / 2, -3.149)
  }

  // A folded towel hanging below the dispenser near the sink.
  block(ink, 2.535, 0.592, -3.426, 0.304, 0.267, 0.019, 0.008)
  block(0xc8ccc9, 2.535, 0.592, -3.354, 0.311, 0.286, 0.133, 0.023)
  block(ink, 2.535, 0.49, -3.286, 0.235, 0.018, 0.007, 0.003)
  block(0x45737b, 2.536, 0.61, -3.285, 0.023, 0.103, 0.006, 0.003)
  block(0x8fb8ad, 2.536, 0.583, -3.281, 0.015, 0.039, 0.003)
  const sheet = new T.PlaneGeometry(0.202, 0.107, 18, 5)
  const p = sheet.attributes.position
  for (let i = 0; i < p.count; i++) {
    const v = 0.5 - p.getY(i) / 0.107
    p.setZ(i, v * (0.012 + 0.006 * Math.cos(77 * p.getX(i))))
    p.setY(i, p.getY(i) + 0.015 * v * p.getX(i))
  }
  sheet.computeVertexNormals()
  piece(sheet.toNonIndexed(), paper, 2.535, 0.436, -3.282)
  const mesh = new T.Mesh(
    mergeGeometries(parts),
    new T.MeshStandardMaterial({ map: drawing(), vertexColors: true, roughness: 0.64 }),
  )
  mesh.name = 'Service counter fittings'
  return mesh
}
