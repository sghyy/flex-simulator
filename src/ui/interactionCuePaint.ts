import * as T from 'three'
import type { InteractionCue, EdgeArrow } from './interactionCue.ts'

function decal(layer: T.Scene, order: number, base: number) {
  const surface = document.createElement('canvas')
  surface.width = surface.height = base * 2
  const ctx = surface.getContext('2d')!
  const map = new T.CanvasTexture(surface)
  map.colorSpace = T.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    }),
  )
  sprite.frustumCulled = false
  sprite.visible = false
  sprite.renderOrder = order
  layer.add(sprite)
  function place(width: number, height: number, x: number, y: number, w: number, h: number) {
    sprite.scale.set((2 * w) / width, (2 * h) / height, 1)
    sprite.position.set((2 * x) / width - 1, 1 - (2 * y) / height, -0.54)
    sprite.visible = true
  }
  return { ctx, sprite, map, place }
}

const paths = {
  mouse: 'M5 9a7 7 0 0 1 14 0v6a7 7 0 1 1 -14 0z M12 2v8 M5 10h14 M9 6v1',
  walk: 'M18 4a2 2 0 1 1 -4 0a2 2 0 1 1 4 0 M8 13l1-4 6-2 3 4 3 1 M15 7l-2 7 4 3 1 5 M13 14l-2 5-5 2',
  tap: 'M10 11V4a1.7 1.7 0 0 1 3.4 0v5l4.7 1a3 3 0 0 1 2 3.2l-.9 6.2a2 2 0 0 1-2 1.8H11a3 3 0 0 1-2.1-1L4 14a1.8 1.8 0 0 1 2.6-2.4l3.4 2.7 M6 4H3 M20 4h-3',
  choose: 'M7 2h10v8H7z M5 10h14v6l-2 2H7l-2-2z M12 18v4 M10 5v2 M14 5v2',
  blocked: 'M12 7v6 M12 17v.2 M12 2a10 10 0 1 1-.01 0',
  feedback: 'M5 12h14 M12 5v14 M12 2a10 10 0 1 1-.01 0',
}
const font = '"Segoe UI","Microsoft YaHei",system-ui,sans-serif'
const mint = '#92f1da',
  amber = '#ffd48a'

export function cuePaint(layer: T.Scene) {
  // One small cached texture per element. Movement only changes the sprite
  // transform, never the texture or the main HUD.
  const card = decal(layer, 1.25, 1)
  const arrow = decal(layer, 1.5, 40)
  arrow.map.center.set(0.5, 0.5)
  const a = arrow.ctx
  a.scale(2, 2)
  a.beginPath()
  a.arc(20, 20, 18, 0, 2 * Math.PI)
  a.fillStyle = 'rgba(9,27,39,.90)'
  a.strokeStyle = 'rgba(184,252,235,.66)'
  a.lineWidth = 1
  a.fill()
  a.stroke()
  a.beginPath()
  a.moveTo(12.7, 12)
  a.lineTo(30, 20)
  a.lineTo(12.7, 28)
  a.lineTo(16, 20)
  a.closePath()
  a.fillStyle = mint
  a.fill()
  let cache = ''
  let cardWidth = 0,
    cardHeight = 0
  function label(cue: InteractionCue, available: number, tight: boolean) {
    const key = [available, tight, cue.kind, cue.title, cue.detail, cue.control].join('|')
    if (cache === key) return
    cache = key
    const ctx = card.ctx
    const head = '650 ' + (tight ? 13 : 14) + 'px ' + font
    const sub = '500 ' + (tight ? 12 : 12.5) + 'px ' + font
    const left = tight ? 43 : 51
    ctx.font = head
    const titleWidth = ctx.measureText(cue.title).width
    ctx.font = sub
    const detailWidth = ctx.measureText(cue.detail).width
    cardWidth = Math.min(available, Math.ceil(Math.max(titleWidth, detailWidth)) + left + 18)
    cardHeight = tight ? 48 : 58
    if (ctx.canvas.width !== cardWidth * 2 || ctx.canvas.height !== cardHeight * 2) {
      card.map.dispose()
      ctx.canvas.width = cardWidth * 2
      ctx.canvas.height = cardHeight * 2
    }
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, cardWidth, cardHeight)
    ctx.fillStyle = 'rgba(10,26,38,.92)'
    ctx.strokeStyle = 'rgba(207,238,241,.22)'
    ctx.beginPath()
    ctx.roundRect(0.5, 0.5, cardWidth - 1, cardHeight - 1, 13)
    ctx.fill()
    ctx.stroke()
    const accent = cue.kind === 'blocked' ? amber : mint
    ctx.save()
    ctx.translate(tight ? 22 : 26, cardHeight / 2)
    ctx.fillStyle = accent + '18'
    ctx.beginPath()
    ctx.arc(0, 0, tight ? 14 : 16, 0, Math.PI * 2)
    ctx.fill()
    ctx.scale(0.78, 0.78)
    ctx.translate(-12, -12)
    ctx.strokeStyle = accent
    ctx.lineWidth = 2
    ctx.lineJoin = ctx.lineCap = 'round'
    ctx.stroke(new Path2D(paths[cue.control ?? (cue.kind === 'blocked' ? 'blocked' : 'feedback')]))
    ctx.restore()
    ctx.textBaseline = 'middle'
    ctx.font = head
    ctx.fillStyle = accent
    ctx.fillText(cue.title, left, cardHeight / 2 - 9, cardWidth - left - 12)
    ctx.font = sub
    ctx.fillStyle = '#f3f8fb'
    ctx.fillText(cue.detail, left, cardHeight / 2 + 10, cardWidth - left - 12)
    card.map.needsUpdate = true
  }

  return {
    hide() {
      card.sprite.visible = arrow.sprite.visible = false
    },
    caption(cue: InteractionCue, w: number, h: number, top: number, glass?: T.Box2) {
      const edge = w < 510 || h < 460 ? 12 : 18
      const tight = h < 460 || w < 385
      const maximum = Math.max(1, Math.min(w - 2 * edge, tight ? 278 : 340))
      label(cue, maximum, tight)
      let x = edge,
        y = top
      // A guided stance may bring the screen against the left edge.
      // Try its opposite side, then the space below the panel.
      if (
        glass &&
        y < glass.max.y &&
        y + cardHeight > glass.min.y &&
        x + cardWidth > glass.min.x &&
        x < glass.max.x
      ) {
        if (glass.max.x + edge < w - cardWidth - edge) x = w - cardWidth - edge
        else if (glass.max.y + cardHeight + 92 < h) y = glass.max.y + 6
        else if (glass.min.y > cardHeight + 6 && top <= 14) y = 4
        else if (glass.min.x > edge + 185) {
          const width = Math.floor(glass.min.x - edge - 6)
          card.place(w, h, x + width / 2, y + cardHeight / 2, width, cardHeight)
          return { x, y, width, height: cardHeight }
        }
      }
      card.place(w, h, x + cardWidth / 2, y + cardHeight / 2, cardWidth, cardHeight)
      return { x, y, width: cardWidth, height: cardHeight }
    },
    direction(where: EdgeArrow, w: number, h: number) {
      arrow.place(w, h, where.x, where.y, 38, 38)
      // Rotate the square texture before the viewport's unequal X/Y scales.
      // Rotating the sprite itself would skew diagonal arrows on wide screens.
      arrow.map.rotation = -where.angle
    },
  }
}
