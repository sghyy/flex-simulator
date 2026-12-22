import { CanvasTexture, Color, Float32BufferAttribute, MeshStandardMaterial, SRGBColorSpace,
  type Vector2 } from 'three'

export type ShellFinish = 'custom' | 'official'

const graphite = new Color(0x393e44)
const aspect = 8

/** Shared by all custom shells in the current recording. Paint onto the
 * diffuse map itself so the lettering follows lighting, fades and inspection. */
function printedGraphite() {
  // Geometry can also be built in a headless reader without a canvas.
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = canvas.width / aspect
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = graphite.getStyle()
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#dee3e6'
  ctx.font = 'bold 92px Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('CUSTOM LABWARE', canvas.width / 2, canvas.height / 2, canvas.width * .92)
  const map = new CanvasTexture(canvas)
  map.name = 'CUSTOM LABWARE'
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}

export function shellMaterial(finish: ShellFinish) {
  const custom = finish === 'custom'
  const map = custom ? printedGraphite() : null
  return new MeshStandardMaterial({
    name: custom ? 'Custom labware / graphite' : 'Official labware / neutral',
    color: custom ? (map ? 0xffffff : graphite) : 0xcbd0d4,
    map, vertexColors: true, roughness: .42, metalness: 0,
  })
}

/** Coordinates are in local definition mm. Only the flat front segment
 * traverses the print. Round corners stay in the solid border of the clamped
 * map. Other faces sample the unprinted margin. No decal mesh or offset. */
export function frontMarkUV(count: number, start: number, edge: Vector2[], front: number,
  centerX: number, width: number, height: number) {
  const uv = new Float32Array(2 * count)
  const printWidth = Math.min(width * .68, height * 4, 60)
  const halfV = height * aspect / (2 * printWidth)
  for (const [i, p] of edge.entries()) {
    // The outer strip emits a lower and an upper vertex for each point.
    const j = 2 * (start + i * 2)
    uv[j] = uv[j + 2] = .5 + (p.x - centerX) / printWidth
    if (Math.abs(p.y - front) < 1e-7) {
      uv[j + 1] = .5 - halfV
      uv[j + 3] = .5 + halfV
    }
  }
  return new Float32BufferAttribute(uv, 2)
}
