import type { SetupRow } from '../runtime/protocolView.ts'
import { type Painter, BLUE, INK, MUTED, PALE, PANEL, WHITE, YELLOW } from './protocolPaint.ts'
import { table, thumbnail } from './protocolCatalog.ts'

export type ChecklistViews = {
  map: boolean
  slot: string
  layer: number
  toggleMap: () => void
  selectSlot: (slot: string) => void
  selectLayer: (index: number) => void
  cameraEnabled: boolean
  camera: (p: Painter) => void
}

function stacks(rows: readonly SetupRow[]) {
  const groups = new Map<string, SetupRow[]>()
  for (const item of rows) {
    const slot = item.slot.replace(/\++$/, '')
    groups.set(slot, [...(groups.get(slot) ?? []), item])
  }
  return groups
}

export function setupItems(
  p: Painter, items: SetupRow[], hardware: boolean, inspect: boolean, a: ChecklistViews,
) {
  const { label, t, box, add, button } = p
  const grouped = stacks(items)
  const slots = [...grouped.keys()]
  const browse = (slot: string) => {
    if (!hardware && grouped.get(slot)?.some(r => r.part)) a.selectSlot(slot)
  }
  if (a.map) {
    box(277, 136, 470, 324, PANEL, 6)
    for (let i = 0; i < 4; i++) {
      const cy = 141 + i * 79
      label('ABCD'[i], 247, cy + 37, 22, INK, 700, 32, 'center')
      for (let n = 0; n < 4; n++) {
        const x = 282 + n * 115
        const slot = 'ABCD'[i] + (n + 1)
        const layers = grouped.get(slot)
        const top = layers?.at(-1)
        const color = !top ? WHITE : top.match ? hardware ? '#626467' : PALE : YELLOW
        box(x, cy, 110, 74, color, 5)
        if (top && !hardware && top.part) {
          thumbnail(p, top.part, x + 8, cy + 6, 94, 62)
          add(x, cy, 110, 74, () => browse(slot))
        } else if (top) p.multi(top.label, x + 55, cy + 37, 98, 16, top.match ? WHITE : INK, 600, 3, 'center')
        if (i === 3) label(String(n + 1), x + 55, 479, 22, INK, 700, 32, 'center')
      }
    }
  } else if (hardware || inspect) {
    const rows = items.map(r => [r.slot, r.label || '—', (r.match ? '✓ ' : '! ') + (r.actual || '—')])
    table(p, [t('Location', '位置'), t('Required', '需要'), t('Attached', '当前安装')],
      [192, 364, 356], rows, 124, false, undefined,
      hardware ? undefined : i => browse(items[i].slot.replace(/\++$/, '')), 490)
  } else {
    const h = 94
    label(t('Location', '位置'), 64, 144, 22, MUTED)
    label(t('Labware name', '耗材名称'), 291, 144, 22, MUTED)
    p.list(172, 318, slots.length * h, y => slots.forEach((slot, i) => {
      const rows = grouped.get(slot)!
      const top = y + i * h
      box(40, top, 944, h - 8, PANEL)
      label(slot, 64, top + 43, 24, INK, 600, 112)
      thumbnail(p, rows.at(-1)!.part, 181, top + 12, 93, 62)
      label(rows.at(-1)!.label, 291, top + 43, 23, INK, 600, 536)
      if (rows.length > 1) label('×' + rows.length, 849, top + 43, 22, MUTED)
      p.glyph('next', 933, top + 43, 30)
      add(40, top, 944, h - 8, () => browse(slot))
    }))
    if (!slots.length) label(t('No items', '无项目'), 512, 310, 28, MUTED, 400, 660, 'center')
  }
  button(a.map ? t('List view', '列表视图') : t('Map view', '地图视图'), 407, 506, 210, 64, a.toggleMap)
}

export function stackDetails(
  p: Painter, items: SetupRow[], a: ChecklistViews, showInfo?: () => void,
) {
  const { t, label, button } = p
  p.back(t('Labware in ', '位置 ') + a.slot, () => a.selectSlot(''))
  const layers = stacks(items).get(a.slot)?.filter(row => row.part).reverse() ?? []
  if (!layers.length) {
    label(t('No items', '无项目'), 512, 312, 28, MUTED, 400, 900, 'center')
    return
  }
  const group = layers.length > 1
  const index = Math.min(a.layer, layers.length - 1)
  const item = layers[index]
  const center = group ? 700 : 512
  if (group) {
    label(t('Total stacked ', '堆叠数量 ') + layers.length, 968, 62, 24, MUTED, 400, 300, 'right')
    p.list(134, 402, layers.length * 88, y => layers.forEach((r, i) => {
      button(r.label, 40, y + i * 88, 380, 80, () => a.selectLayer(i), i === index ? BLUE : PANEL,
        i === index ? WHITE : INK, 22, 12)
    }))
  }
  label(item.label, center, 166, 26, INK, 700, group ? 532 : 908, 'center')
  thumbnail(p, item.part, center - 225, 205, 450, 300)
  if (showInfo) {
    p.add(center - 225, 205, 450, 300, showInfo)
    label(t('View protocol liquids', '查看协议液体列表'), center, 550, 22, BLUE, 600, 530, 'center')
    p.add(center - 225, 513, 450, 70, showInfo)
  }
}
