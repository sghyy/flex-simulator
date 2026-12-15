import * as T from 'three'

// The drawer, face plate and liner each move as a unit. Bake their small
// contact shadows in local millimetres once, retaining the lit bevels.
export function finishMap(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const c = canvas.getContext('2d')!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, width, height)
  draw(c)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// RoundedBoxGeometry has independent UVs for every face. A neutral texel
// on the reverse and the four sides prevents the imprint from repeating.
export function faceUV(
  g: T.BufferGeometry,
  face: 'top' | 'front' | 'back',
  from = 0,
  span = 1,
) {
  const { uv } = g.attributes
  const size = uv.count / 6
  const start = size * (face === 'top' ? 2 : face === 'front' ? 4 : 5)
  for (let i = 0; i < uv.count; i++) {
    if (i >= start && i < start + size) uv.setY(i, from + span * uv.getY(i))
    else uv.setXY(i, 0, 1)
  }
}

function impression(
  c: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, blur: number, opacity: number,
) {
  // Put the source outside the texture so only its penumbra remains.
  c.save()
  c.shadowBlur = blur
  c.shadowOffsetX = 1024
  c.shadowColor = `rgba(10, 26, 33, ${opacity})`
  c.fillRect(x - 1024, y, w, h)
  c.restore()
}

const atlasHeight = 736
const pieces = [
  { offset: 12, height: 190, bar: 38 },
  { offset: 222, height: 500, bar: 48 },
]

export function enamelFinish() {
  return finishMap(585, atlasHeight, (c) => {
    for (const { offset, height, bar } of pieces) {
      c.save()
      c.translate(292.5, offset)
      c.beginPath()
      c.rect(-292.5, 0, 585, height)
      c.clip()
      const bounce = c.createLinearGradient(0, 0, 0, height)
      bounce.addColorStop(0, '#c5ced1')
      bounce.addColorStop(0.12, '#f4f6f7')
      bounce.addColorStop(0.35, '#ffffff')
      bounce.addColorStop(1, '#e1e5e4')
      c.fillStyle = bounce
      c.fillRect(-293, 0, 586, height)
      impression(c, -131, bar + 6, 273, 16, 19, 0.39)
      for (const side of [-1, 1]) {
        impression(c, side * 128 - 8, bar - 10, 18, 24, 6, 0.62)
        impression(c, side * 128 - 4, bar - 4, 14, 18, 12, 0.36)
      }
      c.restore()
    }
  })
}

export function enamelFace(g: T.BufferGeometry, tall: boolean, sign: number) {
  const { offset, height } = pieces[tall ? 1 : 0]
  faceUV(g, sign > 0 ? 'front' : 'back', 1 - (offset + height) / atlasHeight, height / atlasHeight)
}

export function insertFinish() {
  return finishMap(507, 432, (c) => {
    for (const x of [0, 97.5, 409.5, 507]) impression(c, x - 4, 0, 10, 432, 12, 0.61)
    impression(c, 98, 126, 311, 9, 10, 0.51)
    for (const y of [242, 432]) impression(c, 0, y - 4, 507, 9, 10, 0.51)
    for (const x of [3, 417]) impression(c, x, 273, 87, 149, 9, 0.33)
    impression(c, 108, 140, 292, 93, 9, 0.33)
    // The pad stays put while the screwdriver can leave it.
    impression(c, 124, 310, 260, 80, 7, 0.46)
  })
}
