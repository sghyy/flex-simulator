import { rows, type Assembly } from '../runtime/assembly.ts'
import { deckPosition, hardwareChoices } from './deck.ts'
import type { DisplayLanguage } from './messages.ts'

// Flex 10.1.0 DeckConfigurator uses the OT-3 v5 deck viewBox, with +Y pointing up.
// Map both the drawing and the touch rectangles from that space into the 1024 × 600 LCD.
export function deckFrame(x: number, y: number, w: number, h: number, expanded = false) {
  const width = 854.995 + (expanded ? 220 : 0)
  const scale = Math.min(h / 581.74, w / width)
  return {
    scale,
    left: x + w / 2 - (width / 2 - 204.31) * scale,
    bottom: y + h / 2 + (581.74 / 2 - 76.59) * scale,
  }
}
const { scale, left, bottom } = deckFrame(0, 124, 1024, 455)
const font =
  '20px "Public Sans", "Segoe UI", "Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", sans-serif'
const ink = '#16212d'
const blue = '#006cfa'
const empty = '#bfdcfd'
const filled = '#626467'

// These are the short labels on the deck diagram, not the module picker names.
const captions = {
  temperature: ['Temperature', '温控模块'],
  shaker: ['Heater-Shaker', '热震荡模块'],
  magnetic: ['Mag', '磁性'],
  cycler: ['Thermocycler', '热循环模块'],
  reader: ['Absorbance', '吸光度'],
  stacker: ['Stacker', '外置堆栈'],
  staging: ['Stage', '暂存'],
  trash: ['Trash bin', '垃圾桶'],
  chute: ['Waste', '垃圾'],
  vacuum: ['Vacuum', '真空模块'],
  held: ['Clearance', '预留净空'],
  busy: ['Occupied', '已占用'],
}
type Tile = keyof typeof captions
type Hit = (x: number, y: number, w: number, h: number, slot: string, op: 'add' | 'remove') => void

// A right-hand cutout can show two independently selectable positions.
// A stacker or staging area alone leaves its inner position available.
function innerTile(fixture?: string): Tile | undefined {
  if (fixture?.startsWith('vacuum')) return 'vacuum'
  if (fixture?.startsWith('chute')) return 'chute'
  if (fixture && Object.hasOwn(captions, fixture)) return fixture as Tile
}

function circleIcon(ctx: CanvasRenderingContext2D, x: number, y: number, remove: boolean) {
  ctx.save()
  ctx.translate(x, y)
  if (remove) ctx.rotate(Math.PI / 4)
  ctx.beginPath()
  ctx.arc(0, 0, 16, 0, Math.PI * 2)
  ctx.fillStyle = remove ? '#ffffff' : blue
  ctx.fill()
  ctx.fillStyle = remove ? filled : empty
  ctx.fillRect(-8, -2, 16, 4)
  ctx.fillRect(-2, -8, 4, 16)
  ctx.restore()
}

function axisLabel(ctx: CanvasRenderingContext2D, label: string, x: number, y: number) {
  const width = ctx.measureText(label).width + 18
  ctx.beginPath()
  ctx.roundRect(x - width / 2 + 1, y - 17, width - 2, 34, 11)
  ctx.lineWidth = 2
  ctx.strokeStyle = ink
  ctx.stroke()
  ctx.fillStyle = ink
  ctx.fillText(label, x - 1, y)
}

// A CSS dashed border restarts at each corner. A single dashed canvas path
// shifts the opposite edge by a different amount on wide and narrow cells.
function dashedBorder(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.clip()
  ctx.fillStyle = blue
  const columns = Math.round((width - 8) / 12)
  const rows = Math.round((height - 8) / 12)
  for (let i = 0; i <= columns; i++) {
    const x = (i * (width - 8)) / columns
    ctx.fillRect(x, 0, 8, 4)
    ctx.fillRect(x, height - 4, 8, 4)
  }
  for (let i = 0; i <= rows; i++) {
    const y = (i * (height - 8)) / rows
    ctx.fillRect(0, y, 4, 8)
    ctx.fillRect(width - 4, y, 4, 8)
  }
}

function button(ctx: CanvasRenderingContext2D, width: number, height: number, text?: string, held = false) {
  ctx.beginPath()
  ctx.roundRect(0, 0, width, height, 4)
  ctx.fillStyle = held ? '#e2e5e8' : text ? filled : empty
  ctx.fill()
  if (held) {
    ctx.fillStyle = ink
    ctx.fillText(text!, width / 2, height / 2)
    return
  }
  if (text) {
    const textWidth = ctx.measureText(text).width
    ctx.fillStyle = '#ffffff'
    ctx.fillText(text, width / 2 - 20, height / 2)
    const icon = (width + textWidth) / 2 + 4
    circleIcon(ctx, icon, height / 2, true)
  } else {
    dashedBorder(ctx, width, height)
    circleIcon(ctx, width / 2, height / 2, false)
  }
}

export function drawDeckMap(
  ctx: CanvasRenderingContext2D,
  state: Assembly,
  language: DisplayLanguage,
  hit: Hit,
) {
  const locale = language === 'zh-CN' ? 1 : 0
  ctx.save()
  ctx.translate(left, bottom)
  ctx.scale(scale, scale)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '600 ' + font

  function draw(slot: string, x: number, y: number, width: number, tile?: Tile) {
    const height = tile === 'cycler' ? 290 : 102
    const top = -y - height
    ctx.save()
    ctx.translate(x, top)
    if (!tile && !hardwareChoices(state, slot).length) tile = 'busy'
    const blocked = tile === 'held' || tile === 'busy'
    button(ctx, width, height, tile ? captions[tile][locale] : undefined, blocked)
    ctx.restore()
    const px = left + x * scale,
      py = bottom + top * scale
    const w = width * scale,
      h = height * scale
    // The installed label and its cross are one button on the Flex LCD.
    if (!blocked) hit(px, py, w, h, slot, tile ? 'remove' : 'add')
  }

  rows.forEach((row, i) => {
    const y = (3 - i) * 107 - 8
    const first = deckPosition(state, row + '1')
    if (!first.owner) draw(first.slot, -100, y, 243.5, innerTile(first.fixture))
    const middle = deckPosition(state, row + '2')
    draw(middle.slot, 148.5, y, 159, innerTile(middle.fixture))

    const right = deckPosition(state, row + '3')
    const tile = right.owner ? 'held' : innerTile(right.fixture)
    if (tile === 'vacuum' || tile === 'held') draw(right.slot, 312.5, y, 322, tile)
    else if (tile && tile !== 'chute' && tile !== 'magnetic') draw(right.slot, 312.5, y, 250, tile)
    else {
      draw(right.slot, 312.5, y, 159, tile)
      const outer = deckPosition(state, row + '4')
      const extension =
        outer.fixture === 'stacker' || outer.fixture === 'staging' ? outer.fixture : undefined
      if (extension || !outer.blocked) draw(outer.slot, 476.5, y, 159, extension)
    }
  })

  drawDeckAxes(ctx, true)
  ctx.restore()
}

export function drawDeckAxes(ctx: CanvasRenderingContext2D, fourth: boolean) {
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '700 ' + font
  rows.forEach((label, i) => axisLabel(ctx, label, -127, -418 + (i + 0.5) * 107))
  // The bottom legend uses its own 244/168 spacing in the device UI.
  const columns = fourth ? [22, 228, 396, 564] : [22, 228, 434]
  columns.forEach((x, i) => axisLabel(ctx, String(i + 1), x, 35))
  ctx.restore()
}
