// Vector artwork is drawn locally so the simulated panel remains usable offline.
const glyphs = {
  back: 'M20 12H4 M11 5L4 12L11 19',
  next: 'M9 6L15 12L9 18',
  power: 'M12 2V12 M7 5A9 9 0 1 0 17 5',
  restart: 'M12 3V1L15 4L12 7V5 M12 4A8 8 0 1 0 19 8',
  home: 'M3 11L12 3L21 11 M5 10V21H10V14H14V21H19V10',
  lamp: 'M9 18H15 M10 21H14 M9 15C9 13 5 12 5 8A7 7 0 0 1 19 8C19 12 15 13 15 15Z',
  deck: 'M3 3H21V21H3Z M3 9H21 M3 15H21 M9 3V21 M15 3V21',
  network: 'M2 8Q12 0 22 8 M5 12Q12 6 19 12 M8 16Q12 12 16 16 M12 19V20',
  robot: 'M3 2H21V21H3Z M6 21V7H18V21 M3 18H21 M16 9H21V13H16Z M16 4.5H18',
  version: 'M3 5V11H9 M3 11A9 9 0 1 1 6 19 M12 7V12L15 15',
  globe: 'M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12 M3 12H21 M12 3C6 8 6 16 12 21C18 16 18 8 12 3Z',
  folder: 'M2 5H9L12 8H22V20H2Z',
  update: 'M12 3V16 M6 11L12 17L18 11 M4 17V21H20V17',
  sleep: 'M10 3A9 9 0 1 0 21 14A9 9 0 0 1 10 3Z',
  brightness:
    'M12 2V4 M12 20V22 M2 12H4 M20 12H22 M5 5L6 6 M18 18L19 19 M5 19L6 18 M18 6L19 5 M7 12A5 5 0 1 0 17 12A5 5 0 1 0 7 12',
  camera: 'M2 7H7L9 4H15L17 7H22V20H2Z M8 13A4 4 0 1 0 16 13A4 4 0 1 0 8 13',
  devices: 'M2 4H17V15H2Z M8 15V19 M5 19H11 M20 10H14V21H22V10Z',
  privacy: 'M12 2L20 5V12Q20 17 12 22Q4 17 4 12V5Z M8 12L11 15L16 9',
  plus: 'M4 12H20 M12 4V20',
  key: 'M10 15L4 21H2V17L9 10A7 7 0 1 1 14 15L12 17Z M15 8A1 1 0 1 1 17 8A1 1 0 1 1 15 8',
  recovery: 'M2 12H7L10 4L14 20L17 12H22 M5 6L2 9V3 M19 18L22 15V21',
  gantry: 'M3 21V3H21V21 M3 8H21 M9 8V14H15V8 M12 14V19 M9 17L12 20L15 17',
  stacker: 'M5 2H19V22H5Z M8 6H16 M8 10H16 M8 14H16 M8 18H16',
  channel: 'M7 3V15 M17 9V21 M17 9A3 3 0 1 0 17 3A3 3 0 1 0 17 9 M7 15A3 3 0 1 0 7 21A3 3 0 1 0 7 15 M7 9L17 15',
  tools: 'M14 7A5 5 0 0 0 7 2L10 6L6 10L2 7A5 5 0 0 0 9 14L17 22L22 17L14 9Z',
  warning: 'M2 21L12 3L22 21Z M12 10V14 M12 17V17.3',
  lock: 'M5 10H19V21H5Z M8 10V7A4 4 0 1 1 16 7V10 M12 14V17',
  check: 'M4 12L10 18L20 6',
  temperature: 'M8 13V5A3 3 0 0 1 14 5V13A5 5 0 1 1 8 13Z M11 9V17 M10 17H12 M18 5H20 M18 9H20',
}

export type Glyph = keyof typeof glyphs

export function icon(
  ctx: CanvasRenderingContext2D,
  key: Glyph,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  ctx.save()
  ctx.translate(x - size / 2, y - size / 2)
  ctx.scale(size / 24, size / 24)
  ctx.strokeStyle = color
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.lineWidth = 2
  ctx.stroke(new Path2D(glyphs[key]))
  ctx.restore()
}

// Original composition in the bounds of the on-device empty-state illustration.
export function emptyArt(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.fillStyle = '#f1b73e'
  ctx.fill(new Path2D('M59 141L127 44Q144 14 164 44L230 141Q232 144 227 144H61Q56 144 59 141'))
  ctx.save()
  ctx.clip(new Path2D('M57 144L114 63L165 144Z'))
  ctx.fillStyle = 'rgba(180,66,24,.39)'
  // Stable grain, independent of redraw count.
  let seed = 67
  for (let i = 0; i < 650; i++) {
    seed = (seed * 16807) % 2147483647
    const dx = seed / 2147483647
    seed = (seed * 16807) % 2147483647
    ctx.fillRect(65 + 100 * dx, 67 + 80 * Math.sqrt(seed / 2147483647), 1.3, 1.3)
  }
  ctx.restore()
  ctx.strokeStyle = '#cc6027'
  ctx.lineWidth = 20
  ctx.beginPath()
  ctx.arc(66, 108, 29, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 4
  ctx.stroke(new Path2D('M36 83L92 80 M31 123L48 114 M83 99L101 91 M50 142L90 137'))
  ctx.lineWidth = 5.5
  ctx.lineJoin = 'round'
  ctx.stroke(new Path2D('M124 89Q134 72 149 83Q165 50 191 78C195 41 221 41 223 75Q244 62 257 89Z'))
  ctx.fillStyle = '#9e39a8'
  ctx.fill(new Path2D('M143 127L218 108A39 39 0 0 1 143 127'))
  ctx.translate(100, 22)
  ctx.fillStyle = '#29b957'
  ctx.beginPath()
  for (let i = 0; i < 20; i++) {
    const angle = (i * Math.PI) / 10
    const r = i % 2 ? 14 : 19
    ctx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r)
  }
  ctx.fill()
  ctx.restore()
}
