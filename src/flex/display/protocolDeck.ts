import deckData from '../../../data/assembly/fixtures.json' with { type: 'json' }
import type { DeckItem, DeckSnapshot } from '../playback/protocolDetails.ts'
import { rows } from '../runtime/assembly.ts'
import { carrierSlot, deckPosition } from './deck.ts'
import { deckFrame, drawDeckAxes } from './deckMap.ts'
import { fixtureLabel } from './messages.ts'
import { AMBER, BLUE, DARK_GREEN, GREEN, GREY, INK, MUTED, WHITE, YELLOW, type Painter } from './protocolPaint.ts'

type Ware = Pick<DeckItem, 'kind' | 'cols' | 'rows'> & Partial<DeckItem>
type Handoff = { from: string; to: string; labwareId: string; waitedMs: number; still: boolean }
type View = {
  handoff?: Handoff
  inspect?: (item: DeckItem) => void
  problems?: ReadonlySet<string>
}
type Point = readonly [number, number]

// Robot coordinates in mm, with Y flipped only for display. The positioning of
// a staging area is relative to the third cutout in the corresponding row.
function center(slot: string): Point {
  const [x, y] = deckData.cutouts[carrierSlot(slot) as keyof typeof deckData.cutouts]
  const area = deckData.areas[slot as keyof typeof deckData.areas]
  return [x + area.positionMm[0] + area.sizeMm[0] / 2, -y - area.positionMm[1] - area.sizeMm[1] / 2]
}

export function drawWare(p: Painter, item: Ware, x: number, y: number, w: number, h: number,
  highlight = false, focus?: string) {
  const { box, ctx } = p
  const sx = Math.min(w / (item.width || w), h / (item.height || h))
  const dw = (item.width || w) * sx, dh = (item.height || h) * sx
  x += (w - dw) / 2
  y += (h - dh) / 2
  const border = Math.min(2, dw / 5, dh / 5)
  if (highlight) box(x - 4, y - 4, dw + 8, dh + 8, BLUE, 7)
  box(x, y, dw, dh, MUTED, 4)
  const tint = item.kind === 'tips' ? '#b9d5ec' : item.kind === 'lid' ? '#d7dce3' : '#f9fafb'
  box(x + border, y + border, dw - 2 * border, dh - 2 * border, tint, 3)
  if (item.openings?.length) {
    for (const hole of item.openings) {
      const cx = x + hole.x * sx, cy = y + hole.y * sx
      const a = hole.width * sx, b = hole.height * sx
      ctx.beginPath()
      ctx.roundRect(cx - a / 2, cy - b / 2, a, b, hole.round ? Math.min(a, b) / 2 : Math.min(a, b) * 0.08)
      const active = focus && hole.fill && (hole.fill.id ?? hole.fill.name) === focus
      const fill = focus && !active ? undefined : hole.fill?.color
      ctx.fillStyle = fill ?? (item.kind === 'tips' ? '#526f8d' : '#ced1d5')
      ctx.fill()
      ctx.lineWidth = Math.min(1.5, Math.min(a, b) * 0.11)
      ctx.strokeStyle = GREY
      ctx.stroke()
      if (focus && Math.min(a, b) >= 16) {
        const rgb = parseInt((fill ?? '#ced1d5').slice(1, 7), 16)
        const bright = (rgb >> 16) * .299 + (rgb >> 8 & 255) * .587 + (rgb & 255) * .114
        const size = Math.min(16, Math.min(a, b) * .53, a / (.72 * hole.well.length + .3))
        if (size >= 8) p.label(hole.well, cx, cy, size, bright < 148 ? WHITE : INK, 600, a, 'center')
      }
    }
  } else if (item.cols && item.rows && item.kind !== 'lid') {
    // Compact inventory summaries contain counts only.
    const cols = Math.min(24, item.cols), rows = Math.min(16, item.rows)
    const dx = (dw - 8) / cols, dy = (dh - 8) / rows
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      box(x + 4 + dx * (i + 0.12), y + 4 + dy * (j + 0.12), dx * 0.76, dy * 0.76, GREY, 3)
    }
  } else if (dw > 14 && dh > 14) {
    box(x + 6, y + 6, dw - 12, dh - 12, item.kind === 'lid' ? '#eef1f5' : '#bfc6cb', 3)
  }
}

function clips(p: Painter, x: number, y: number) {
  for (const u of [-1, 1]) for (const v of [-1, 1]) {
    p.box(x + u * 66 - 2, y + v * 40 - 6, 4, 12, MUTED, 1)
    p.box(x + u * 61 - 7, y + v * 44 - 2, 14, 4, MUTED, 1)
  }
}

// This layer is only a plan view. Leave the plate footprint visible on top
// of nested modules and draw their extended housings in the reserved slots.
function fixture(p: Painter, part: string, x: number, y: number) {
  const { box } = p
  if (part === 'staging') return
  if (part === 'stacker' || part === 'reader') {
    const end = x + 164
    box(x - 76, y - 50, 316, 100, '#414348', 9)
    box(end - 70, y - 43, 139, 86, '#90969d', 6)
    box(end - 61, y - 36, 121, 72, part === 'stacker' ? INK : WHITE, 6)
    for (const k of [-1, 1]) box(end + k * 52 - 4, y - 32, 8, 64, '#cbcdd0', 2)
  } else if (part === 'cycler') {
    box(x - 88, y - 182, 176, 229, '#404246', 10)
    box(x - 83, y - 172, 166, 104, '#b6bec8', 8)
    box(x - 77, y - 165, 154, 91, '#d7dbdf', 6)
    box(x - 49, y - 139, 98, 34, MUTED, 6)
    box(x - 36, y - 127, 72, 10, INK, 2)
  } else if (part.startsWith('vacuum')) {
    box(x - 76, y - 50, 441, 207, MUTED, 10)
    box(x + 80, y - 43, 277, 192, '#a4abb3', 8)
    for (let i = 0; i < 10; i++) box(x + 270, y - 25 + i * 16, 65, 7, MUTED, 2)
    box(x - 65, y + 65, 130, 86, '#c4c8ce', 4)
  } else if (part === 'trash' || part.startsWith('chute')) {
    box(x - 76, y - 49, 152, 98, '#5c5e63', 9)
    box(x - 70, y - 43, 140, 86, '#9a9ea4', 6)
    box(x - 63, y - 37, 126, 74, INK, 5)
    if (part.endsWith('Covered')) box(x - 63, y - 37, 58, 74, '#707782', 4)
    return
  } else {
    box(x - 78, y - 50, 156, 100, '#46474c', 7)
    if (part === 'shaker') {
      for (const u of [-74, 68]) box(x + u, y - 31, 6, 62, WHITE, 1)
    }
  }
  box(x - 66, y - 44, 132, 88, '#cdd1d6', 5)
  if (part === 'magnetic') {
    for (let i = 0; i < 6; i++) box(x - 56 + i * 20, y - 37, 12, 74, '#484e54', 3)
  } else {
    box(x - 61, y - 39, 122, 78, '#8b9299', 4)
    if (part === 'cycler') {
      for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) {
        box(x - 53 + i * 9, y - 35 + j * 9, 7, 7, MUTED, 4)
      }
    }
  }
}

function stack(p: Painter, items: DeckItem[], [x, y]: Point, highlight: boolean) {
  const top = items.at(-1)!
  const lid = top.kind === 'lid' && items.length > 1
  const ware = lid ? items.at(-2)! : top
  drawWare(p, ware, x - 64, y - 43, 128, 86, highlight)
  if (lid) {
    p.box(x - 65, y - 44, 130, 88, '#d8ecff7f', 5)
    p.ctx.lineWidth = 3
    p.ctx.strokeStyle = GREY
    p.ctx.strokeRect(x - 61, y - 40, 122, 80)
  }
  if (items.length > 1) {
    p.box(x + 43, y - 46, 32, 25, BLUE, 5)
    for (let i = 0; i < 3; i++) p.box(x + 51, y - 41 + 6 * i, 16, 3, WHITE, 1)
  }
}

const ease = (n: number) => (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, n)))) / 2

// ODD MoveLabwareOnDeck uses one second per sine-eased phase. Omit the
// off-deck pulse, and reset with the request's own observer time.
export function movePhase(move: Handoff) {
  const before = move.from === 'offDeck' ? 0 : 2
  const after = move.to === 'offDeck' ? 0 : 2
  const length = 3 + before + after
  const time = (move.waitedMs % (length * 1000)) / 1000
  const travel = time - 1 - before
  const opacity = move.still ? 1 : Math.min(ease(time), ease(length - time))
  const flash = move.still ? 1 : travel < 0 ? (before ? ease(1 - Math.abs(travel + 1)) : 0)
    : after ? ease(1 - Math.abs(travel - 2)) : 0
  return { opacity, flash, distance: move.still ? (before ? 0 : 1) : ease(travel) }
}

function transfer(p: Painter, move: Handoff, items: DeckItem[], centers: Map<string, Point>) {
  const from = centers.get(move.from), to = centers.get(move.to)
  if (!(from && to)) return
  const { flash, distance } = movePhase(move)
  const x = from[0] + (to[0] - from[0]) * distance
  const y = from[1] + (to[1] - from[1]) * distance
  const { ctx, box } = p
  if (move.still) {
    ctx.save()
    ctx.translate(...from)
    ctx.rotate(Math.atan2(to[1] - from[1], to[0] - from[0]))
    const length = Math.hypot(to[1] - from[1], to[0] - from[0])
    box(0, -5, length, 10, WHITE, 5)
    box(0, -3, length, 6, BLUE, 3)
    p.play(length - 2, 0, 30, BLUE)
    ctx.restore()
  }
  if (items.length) stack(p, items, [x, y], true)
  ctx.save()
  ctx.globalAlpha *= flash
  ctx.strokeStyle = BLUE
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  for (const k of [-1, 1]) {
    for (const [a, b] of [[1, 0], [1, 1], [0, 1]]) {
      ctx.beginPath()
      ctx.moveTo(x + (68 + 6 * a) * k, y + (47 + 6 * b) * k)
      ctx.lineTo(x + (68 + 16 * a) * k, y + (47 + 16 * b) * k)
      ctx.stroke()
    }
  }
  ctx.restore()
}

/** All three LCD views draw and hit-test with this same transform. No edits
 * or changes to the underlying record are made by the deck renderer. */
export function drawDeck(p: Painter, deck: DeckSnapshot, x: number, y: number, w: number, h: number,
  { handoff, inspect, problems }: View = {}) {
  const { ctx, box, label } = p
  const state = Object.fromEntries(deck.fixtures.map(({ slot, part }) => [slot, { id: slot, part }]))
  const expanded = deck.fixtures.some(f => /^(stacker|vacuum)/.test(f.part))
  const fourth = expanded || deck.fixtures.some(f => /staging|reader/i.test(f.part)) ||
    deck.items.some(i => /^[A-D]4$/.test(i.slot))
  const { left, bottom, scale } = deckFrame(x, y, w, h, expanded)
  const centers = new Map<string, Point>()
  const moving = handoff && deck.items.find(i => i.id === handoff.labwareId)
  const carry: DeckItem[] = []
  const stacks = new Map<string, DeckItem[]>()
  for (const item of deck.items) {
    if (moving && item.stack === moving.stack && item.depth >= moving.depth) {
      carry.push(item)
      continue
    }
    const all = stacks.get(item.slot) ?? []
    all.push(item)
    stacks.set(item.slot, all)
  }
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  if (handoff) ctx.globalAlpha *= movePhase(handoff).opacity
  ctx.translate(left, bottom)
  ctx.scale(scale, scale)
  drawDeckAxes(ctx, fourth)

  for (const row of rows) {
    const extended = !!deckPosition(state, row + '4').outer
    const yy = center(row + '1')[1]
    box(-103, yy - 55, extended ? 743 : 662, 110, WHITE, 5)
    for (const [u, width] of [[-102, 247], [147, 162], [311, extended ? 327 : 247]]) {
      box(u, yy - 53, width, 106, '#a8aaad', 5)
      box(u + 1, yy - 52, width - 2, 104, '#dedede', 4)
    }
    for (let n = 1; n <= 4; n++) {
      const slot = row + n
      const pos = deckPosition(state, slot)
      const c = center(slot)
      centers.set(slot, c)
      if (!pos.owner && (n < 4 || pos.outer || stacks.has(slot))) clips(p, ...c)
    }
  }
  for (const [slot, c] of centers) {
    const pos = deckPosition(state, slot)
    if (!pos.owner && pos.fixture) fixture(p, pos.fixture, ...c)
  }
  for (const [slot, c] of centers) {
    const [u, v] = c
    const items = stacks.get(slot)
    if (problems) {
      const part = deckPosition(state, slot).fixture
      const issue = problems.has(slot)
      if (!part && !issue) continue
      const text = part ? fixtureLabel(part, p.t('en-US', 'zh-CN') === 'en-US' ? 'en-US' : 'zh-CN', true)
        : p.t('Empty', '空置')
      box(u - 68, v - 23, 136, 46, issue ? YELLOW : GREEN, 8)
      p.mark(u - 50, v, !issue, 22)
      label(text, u + 12, v, 17, issue ? AMBER : DARK_GREEN, 600, 100, 'center')
    } else if (items) {
      stack(p, items, c, !!inspect)
      if (inspect) p.add(left + (u - 76) * scale, bottom + (v - 52) * scale, 152 * scale, 104 * scale,
        () => inspect(items.at(-1)!))
    }
  }
  if (handoff) {
    const target = centers.get(handoff.from) ?? centers.get(handoff.to)
    if (target) centers.set('offDeck', [target[0], 185])
    transfer(p, handoff, carry, centers)
  }
  ctx.restore()
}
