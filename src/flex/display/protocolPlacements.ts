import type { DeckItem, DeckSnapshot } from '../playback/protocolDetails.ts'
import { drawDeck, drawWare } from './protocolDeck.ts'
import { BLUE, DARK_GREEN, GREEN, INK, MUTED, PALE, PURPLE, WHITE, type Painter } from './protocolPaint.ts'
import { table } from './protocolTables.ts'

export type DeckBrowse = {
  map: boolean
  confirmed: boolean
  selected?: string
  liquid?: string
}
export type DeckControls = {
  view: DeckBrowse
  change(next: Partial<DeckBrowse>): void
  back(): void
}

// ODD TouchFloatingActionButton floats above (and owns the tap over) the
// scrolling list. Leave enough trailing space for the last row to clear it.
export function switchView(p: Painter, a: DeckControls) {
  const map = a.view.map
  const text = map ? p.t('List view', '列表视图') : p.t('Map view', '地图视图')
  const w = p.width(text, 28) + 48
  p.ctx.save()
  p.ctx.shadowColor = '#0000003b'
  p.ctx.shadowBlur = 6
  p.ctx.shadowOffsetY = 3
  p.box(1000 - w, 516, w, 60, PURPLE, 40)
  p.ctx.restore()
  p.label(text, 1000 - w / 2, 546, 28, WHITE, 600, w, 'center')
  p.hits.unshift({ x: 1000 - w, y: 516, w, h: 60, run: () => a.change({ map: !map }) })
}

function location(p: Painter, slot: string) {
  if (slot === 'offDeck') return p.t('Off deck', '甲板外')
  if (slot.endsWith(':tower')) return slot[0] + '4 · ' + p.t('Tower', '料仓')
  return slot
}

function liquidDetails(p: Painter, item: DeckItem, a: DeckControls) {
  const close = () => a.change({ liquid: undefined })
  p.dim(close, 32, 36, 960, 528)
  p.label(item.name.slice(0, 140), 64, 86, 28, INK, 700, 824)
  p.label('×', 940, 86, 44, INK, 400, 70, 'center')
  p.add(892, 38, 96, 96, close)
  p.box(32, 136, 960, 1, '#cbcccc', 0)
  drawWare(p, item, 64, 168, 544, 364, false, a.view.liquid)
  type Fill = NonNullable<DeckItem['openings'][number]['fill']>
  const groups = new Map<string, { fill: Fill; count: number; min?: number; max?: number }>()
  for (const { fill } of item.openings) {
    if (!fill) continue
    const id = fill.id ?? fill.name
    const row = groups.get(id) ?? { fill, count: 0 }
    row.count++
    if (fill.volume != null) {
      row.min = Math.min(row.min ?? Infinity, fill.volume)
      row.max = Math.max(row.max ?? -Infinity, fill.volume)
    }
    groups.set(id, row)
  }
  const cards = [...groups]
  p.list(168, 364, cards.length * 181, y => {
    for (let i = Math.floor((168 - y) / 181); i < cards.length; i++) {
      const row = y + i * 181
      if (row >= 532) break
      const [id, { fill, count, min, max }] = cards[i]
      const active = a.view.liquid === id
      p.box(640, row, 318, 171, active ? BLUE : '#cbcccc', 12)
      const inset = active ? 4 : 2
      p.box(640 + inset, row + inset, 318 - inset * 2, 171 - inset * 2, active ? PALE : WHITE, 9)
      p.box(658, row + 17, 48, 48, WHITE, 24)
      p.box(670, row + 29, 24, 24, fill.color, 12)
      p.label(p.t(count + (count === 1 ? ' well' : ' wells'), count + ' 孔'), 932, row + 41, 21, MUTED, 400, 194, 'right')
      const name = fill.mixed ? fill.description ?? p.t('Mixed', '混合液') : fill.name
      p.label(name.slice(0, 150), 658, row + 89, 22, INK, 600, 280)
      const range = min == null || max == null ? '—' : +min.toFixed(3) +
        (min !== max ? ' – ' + +max.toFixed(3) : '') + p.t(' µL / well', ' µL / 孔')
      p.box(658, row + 112, Math.min(280, p.width(range, 21) + 24), 42, '#16212d22', 4)
      p.label(range, 670, row + 133, 21, INK, 600, 256)
      p.add(640, row, 318, 171, () => a.change({ liquid: id }))
    }
  }, 968)
}

function stackView(p: Painter, stack: DeckItem[], item: DeckItem, a: DeckControls) {
  const { t, label, box } = p
  const title = t('Labware in', '耗材位置')
  p.back(title, () => a.change({ selected: undefined }))
  const left = 122 + p.width(title, 40, 700)
  const caption = location(p, item.slot)
  const width = p.width(caption, 26) + 36
  box(left, 37, width, 50, INK, 8)
  label(caption, left + width / 2, 62, 26, WHITE, 600, width, 'center')
  const layers = stack.length > 1
  if (layers) {
    const text = t(stack.length + ' stacked', '共 ' + stack.length + ' 层')
    const badge = p.width(text, 22) + 38
    box(984 - badge, 37, badge, 50, '#edeef0', 25)
    label(text, 984 - badge / 2, 62, 22, INK, 600, badge, 'center')
    p.list(132, 448, stack.length * 88, y => {
      for (let i = Math.floor((132 - y) / 88); i < stack.length; i++) {
        const row = y + i * 88
        if (row >= 580) break
        const position = stack.length - i
        const part = stack[position - 1]
        const active = part.id === item.id
        box(40, row, 348, 80, active ? PALE : '#edeef0', 8)
        box(56, row + 19, 42, 42, active ? BLUE : WHITE, 6)
        label(String(position), 77, row + 40, 22, active ? WHITE : INK, 600, 40, 'center')
        p.multi(part.name.slice(0, 160), 116, row + 40, 260, 20, INK, 600)
        p.add(40, row, 348, 80, () => a.change({ selected: part.id }))
      }
    }, 397)
  }
  const cx = layers ? 708 : 512
  p.multi(item.name.slice(0, 200), cx, 150, 540, 22, INK, 700, 2, 'center')
  drawWare(p, item, cx - 272, 192, 544, 330)
  const first = item.openings?.find(h => h.fill)?.fill
  if (first) {
    const text = t('Tap labware to view liquid details', '点按耗材查看液体详情')
    label(text, cx, 562, 20, MUTED, 400, 544, 'center')
    p.add(cx - 272, 192, 544, 390, () => a.change({ liquid: first.id ?? first.name }))
    if (a.view.liquid) liquidDetails(p, item, a)
  }
}

export function placements(p: Painter, deck: DeckSnapshot, a: DeckControls) {
  const groups = new Map<string, DeckItem[]>()
  for (const item of deck.items) {
    const key = item.stack ?? item.id
    const stack = groups.get(key) ?? []
    stack.push(item)
    groups.set(key, stack)
  }
  const item = deck.items.find(i => i.id === a.view.selected)
  if (item) return stackView(p, groups.get(item.stack ?? item.id)!, item, a)
  const open = (item: DeckItem) => a.change({ selected: item.id })
  const { t, label, box } = p
  p.back(t('Labware & liquids', '耗材和液体'), a.back, 580)
  if (a.view.confirmed) {
    const text = t('Placements confirmed', '已确认摆放')
    const w = p.width(text, 22) + 78
    box(984 - w, 32, w, 60, GREEN, 30)
    p.mark(1018 - w, 62, true, 26)
    label(text, 1042 - w, 62, 22, DARK_GREEN)
  } else p.button(t('Confirm placements', '确认摆放'), 716, 32, 268, 60, () => {
    a.change({ confirmed: true })
    a.back()
  })
  if (a.view.map) drawDeck(p, deck, 40, 122, 944, 444, { inspect: open })
  else table(p, 122, [[t('Location', '位置'), 56], [t('Labware name', '耗材名称'), 225]],
    [...groups.values()], (group, y) => {
      const top = group.at(-1)!
      const text = location(p, top.slot)
      const w = Math.min(156, Math.max(60, p.width(text, 20) + 24))
      box(56, y - 22, w, 44, WHITE, 5)
      label(text, 56 + w / 2, y, 20, INK, 600, w - 12, 'center')
      drawWare(p, top, 225, y - 24, 72, 48)
      p.multi(top.name.slice(0, 160), 318, y, group.length > 1 ? 465 : 595, 22, INK, 600)
      if (group.length > 1) label(t(group.length + ' stacked', group.length + ' 层'), 910, y, 20, MUTED, 600, 120, 'right')
      p.glyph('next', 946, y)
      p.add(40, y - 38, 944, 76, () => open(top))
    }, undefined, 84, 114)
  switchView(p, a)
}
