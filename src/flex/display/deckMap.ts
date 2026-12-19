import { rows, type Assembly } from '../runtime/assembly.ts'
import { deckPosition, hardwareChoices } from './deck.ts'
import type { DisplayLanguage } from './messages.ts'
import type { DeckSnapshot } from '../playback/protocolDetails.ts'
import { type Painter, BLUE, WHITE, INK, PALE, GREY, PURPLE } from './protocolPaint.ts'

// Flex 10.1.0 DeckConfigurator uses the OT-3 v5 deck viewBox, with +Y pointing up.
// Map both the drawing and the touch rectangles from that space into the 1024 × 600 LCD.
const scale = 455 / 581.74
const left = 512 - (854.995 / 2 - 204.31) * scale
const bottom = 124 + (581.74 - 76.59) * scale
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

  ctx.font = '700 ' + font
  rows.forEach((label, i) => axisLabel(ctx, label, -127, -418 + (i + 0.5) * 107))
  // The bottom legend uses its own 244/168 spacing in the device UI.
  const columns = [22, 228, 396, 564]
  columns.forEach((x, i) => axisLabel(ctx, String(i + 1), x, 35))
  ctx.restore()
}

type Ware = DeckSnapshot['items'][number]
export function drawWare(p: Painter, item: Pick<Ware, 'kind' | 'cols' | 'rows'>,
  x: number, y: number, w: number, h: number) {
  const tint = item.kind === 'tips' ? '#72c8ef' : '#d0e5eb'
  p.box(x, y, w, h, '#415a66', 4)
  p.box(x + 2, y + 2, w - 4, h - 4, tint, 3)
  const cols = Math.min(item.cols, 24), rows = Math.min(item.rows, 16)
  if (!cols || !rows) {
    p.box(x + 5, y + 5, w - 10, h - 10, item.kind === 'lid' ? '#eef9ff' : '#9ab4be', 2)
    return
  }
  const dx = (w - 8) / cols, dy = (h - 8) / rows
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    p.box(x + 4 + dx * (i + 0.12), y + 4 + dy * (j + 0.12), dx * 0.76, dy * 0.76, '#476776', 3)
  }
}

/** Read-only plan view. Share physical slot ownership with the configuration
 * page. No buttons, hit rectangles or edits are registered by this map. */
export function drawDeck(p: Painter, deck: DeckSnapshot, x: number, y: number, w: number, h: number,
  highlight?: { from?: string; to?: string }) {
  const { ctx, label, box } = p
  const locale = p.t('0', '1') === '0' ? 0 : 1
  const state = Object.fromEntries(deck.fixtures.map(({ slot, part }) => [slot, { id: slot, part }]))
  const stacks = new Map<string, Ware[]>()
  for (const item of deck.items) {
    if (!stacks.has(item.slot)) stacks.set(item.slot, [])
    stacks.get(item.slot)!.push(item)
  }
  const centers = new Map<string, [number, number]>()
  const external = highlight?.from === 'offDeck' || highlight?.to === 'offDeck'
  const width = (w - (external ? 80 : 0)) / 4, height = h / 4
  if (external) {
    centers.set('offDeck', [x + w - 76, y + h / 2])
    box(x + w - 70, y + h / 2 - 22, 68, 44, PALE, 8)
    label(p.t('Off deck', '甲板外'), x + w - 36, y + h / 2, 14, INK, 600, 66, 'center')
  }
  rows.forEach((row, j) => {
    for (let i = 0; i < 4; i++) {
      const slot = row + (i + 1), pos = deckPosition(state, slot)
      const tile = innerTile(pos.fixture)
      const u = x + width * i, v = y + height * j
      const stack = stacks.get(slot), top = stack?.at(-1)
      const active = highlight?.from === slot || highlight?.to === slot
      centers.set(slot, [u + width / 2, v + height / 2])
      if (pos.owner || (i === 3 && pos.inner === 'reader')) continue
      if (i === 3 && !pos.fixture && !top && !active) continue
      const wide = tile === 'reader', tall = tile === 'cycler' || tile === 'vacuum'
      const cw = width * (wide ? 2 : 1), ch = height * (tall ? 2 : 1)
      const ty = tile === 'cycler' ? v - height : v
      const tx = u + cw / 2, my = ty + ch / 2
      const color = highlight?.to === slot ? BLUE : PURPLE
      box(u + 2, ty + 2, cw - 4, ch - 4, active ? color : tile ? '#66737c' : '#c2c8cd', 6)
      box(u + 5, ty + 5, cw - 10, ch - 10, tile ? '#43505a' : '#ecedef', 4)
      if (top) {
        const dw = Math.min(cw - 18, height * 1.22), dh = height - 17
        drawWare(p, top, tx - dw / 2, v + 8, dw, dh)
        if (stack!.length > 1) {
          box(u + cw - 30, v + 6, 24, 20, INK, 5)
          label(String(stack!.length), u + cw - 18, v + 16, 14, WHITE, 600, 24, 'center')
        }
      }
      if (tile && (!top || tall)) label(captions[tile][locale], tx, tall ? v + (tile === 'cycler' ? -0.5 : 1.5) * height : my,
        15, WHITE, 600, cw - 14, 'center')
      box(u + 5, v + 5, 28, 20, active ? color : WHITE, 4)
      label(slot, u + 19, v + 15, 14, active ? WHITE : GREY, 700, 28, 'center')
    }
  })
  const start = centers.get(highlight?.from ?? ''), end = centers.get(highlight?.to ?? '')
  if (!start || !end) return
  const delta = Math.hypot(end[0] - start[0], end[1] - start[1])
  if (delta < 1) return
  ctx.save()
  ctx.translate(...start)
  ctx.rotate(Math.atan2(end[1] - start[1], end[0] - start[0]))
  box(-3, -5, delta - 8, 10, WHITE, 5)
  box(0, -3, delta - 9, 6, BLUE, 3)
  box(-7, -7, 14, 14, PURPLE, 8)
  p.play(delta - 7, 0, 32, WHITE)
  p.play(delta - 7, 0, 24, BLUE)
  ctx.restore()
}
