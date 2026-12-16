import type { ProtocolView, SetupRow } from '../runtime/protocolView.ts'
import {
  type Painter,
  type Actions,
  BLUE,
  PALE,
  LILAC,
  PURPLE,
  WHITE,
  INK,
  MUTED,
  GREY,
  PANEL,
  YELLOW,
  AMBER,
  GREEN,
  DARK_GREEN,
  stamp,
  valueLabel,
} from './protocolPaint.ts'

export type CatalogNav = Actions & {
  back: () => void
  details: (tab: number) => void
  start: () => void
  sort: (n: number) => void
}

export function dashboard(p: Painter, v: ProtocolView, a: CatalogNav, sort: number) {
  const { t, label, multi, box, add, glyph } = p
  const pinned = v.pinned
  const hold = () => a.open('menu')
  const view = () => a.details(0)
  const top = pinned ? 328 : 140
  if (pinned) {
    p.pin(58, 156)
    label(t('Pinned protocols', '置顶协议'), 88, 156)
    box(40, 188, 304, 116, LILAC)
    multi(v.title, 60, 246, 264, 22, INK, 600, 3)
    add(40, 188, 304, 116, view, hold)
  }
  const titles = [t('Protocol Name', '协议名称'), t('Last Run', '上次运行'), t('Date Added', '添加日期')]
  const columns = [40, 557, 749]
  titles.forEach((s, i) => {
    const x = columns[i]
    const active = Math.abs(sort) === i + 1
    const w = Math.max(148, p.width(s, 22) + 64)
    if (active) box(x, top, w, 60, PALE)
    label(s, x + 16, top + 30, 22, active ? INK : MUTED, 600, w - 24)
    if (active) label(sort < 0 ? '↑' : '↓', x + w - 28, top + 28, 27, INK, 600, 30, 'center')
    add(x, top, w, 60, () => a.sort(active ? -sort : i + 1))
  })
  const y = top + 76
  box(40, y, 944, 76, PANEL)
  multi(v.title, 56, y + 38, 481, 22, INK, 600)
  const previous = v.history[0]
  label(
    previous ? stamp(previous.startedAt) : t('No run history', '无运行历史'),
    573,
    y + 38,
    22,
    MUTED,
    400,
    170,
  )
  label(t('Built-in', '内置'), 765, y + 38, 22, MUTED, 400, 201)
  add(40, y, 944, 76, view, hold)
  box(706, 504, 294, 72, PANEL, 36)
  label(t('Quick transfer', '快速转移'), 764, 540, 28, GREY, 600, 210)
  glyph('plus', 741, 540, 36, GREY)
}

export function cardMenu(p: Painter, v: ProtocolView, a: CatalogNav) {
  const { t, dim, box, add, label, play, pin, glyph } = p
  dim(() => a.open(), 356, 168, 312, 264)
  box(382, 194, 28, 28, INK, 14)
  box(384, 196, 24, 24, WHITE, 12)
  play(396, 208, 17, INK)
  label(t('Run protocol', '运行协议'), 428, 212, 28, INK, 400, 226)
  add(356, 168, 312, 88, a.start)
  pin(396, 300)
  label(
    v.pinned ? t('Unpin protocol', '取消置顶') : t('Pin protocol', '置顶协议'),
    428,
    300,
    28,
    INK,
    400,
    226,
  )
  add(356, 256, 312, 88, () => {
    a.open()
    a.send({ type: 'pin' })
  })
  box(356, 344, 312, 88, PANEL)
  box(356, 344, 312, 32, PANEL, 0)
  glyph('lock', 396, 388, 32, GREY)
  label(t('Delete protocol', '删除协议'), 428, 388, 28, GREY, 400, 226)
}

export const hardware = (r: SetupRow) => r.kind !== 'labware'
export function mount(s: string, t: Painter['t']) {
  if (s === 'left') return t('Left Mount', '左侧安装位')
  if (s === 'right') return t('Right Mount', '右侧安装位')
  if (s === 'extension' || s === 'gripper') return t('Extension Mount', '扩展安装位')
  return s
}

export function table(
  p: Painter,
  headings: string[],
  widths: number[],
  rows: string[][],
  y = 248,
  swatch = false,
) {
  const { label, box, t } = p
  const x = widths.map((_, i) => 64 + widths.slice(0, i).reduce((a, b) => a + b, 0))
  headings.forEach((s, i) => label(s, x[i], y + 16, 20, MUTED, 400, widths[i] - 12))
  if (!rows.length) {
    label(t('No items', '无项目'), 512, y + 156, 28, GREY, 600, 512, 'center')
    return
  }
  const h = swatch ? 92 : 60
  p.list(y + 40, 560 - y, rows.length * (h + 8) + 24, (start) => {
    rows.forEach((row, i) => {
      const top = start + i * (h + 8)
      if (top > 600 || top + h < y + 40) return
      box(40, top, 944, h, PANEL)
      if (swatch) {
        box(64, top + 16, 60, 60, '#eee', 8)
        box(80, top + 32, 28, 28, ['#27be39', '#b42aec', '#ffcf14'][i % 3], 14)
      }
      row.forEach((s, j) => {
        const pad = swatch && j === 0 ? 76 : 0
        if (j === 0 && /^[A-D][1-4]$/.test(s)) {
          box(x[j], top + h / 2 - 14, 40, 28, INK, 10)
          box(x[j] + 2, top + h / 2 - 12, 36, 24, PANEL, 8)
          label(s, x[j] + 20, top + h / 2, 18, INK, 600, 36, 'center')
        } else
          label(
            s,
            x[j] + pad,
            top + h / 2,
            22,
            j === 0 ? INK : MUTED,
            j === 0 ? 600 : 400,
            widths[j] - 16 - pad,
          )
      })
    })
  })
}

export function parameterTable(p: Painter, v: ProtocolView, defaults: boolean, y = 248) {
  const { t } = p
  table(
    p,
    [t('Name', '名称'), defaults ? t('Default value', '默认值') : t('Value', '当前值'), t('Range', '范围')],
    [368, 368, 176],
    v.params.map((row) => [
      row.name,
      valueLabel(row, defaults ? row.default : row.value, t),
      row.min !== undefined && row.max !== undefined ? row.min + '–' + row.max : '—',
    ]),
    y,
  )
}

function deck(p: Painter, v: ProtocolView) {
  const { box, label } = p
  const slots = v.rows.filter((r) => r.part && /^[A-D][1-4]\+*$/.test(r.slot))
  const map = new Map<string, SetupRow[]>()
  slots.forEach((r) => {
    const slot = r.slot.slice(0, 2)
    map.set(slot, [...(map.get(slot) ?? []), r])
  })
  p.list(244, 356, 488, (y) => {
    const top = y + 88
    box(308, top - 52, 166, 54, PANEL, 0)
    box(476, top - 52, 166, 54, PANEL, 0)
    box(308, top, 444, 400, '#d2d2d2', 2)
    for (let i = 0; i < 4; i++) {
      const row = 'ABCD'[i],
        cy = top + 74 * i
      box(272, cy + 24, 26, 26, INK, 8)
      box(274, cy + 26, 22, 22, WHITE, 6)
      label(row, 285, cy + 37, 16, INK, 700, 22, 'center')
      for (let n = 1; n <= 4; n++) {
        const x = 308 + 111 * (n - 1)
        const objects = map.get(row + n) ?? []
        const hasModule = objects.some((r) => r.kind === 'module')
        box(x + 1, cy + 1, 109, 72, hasModule ? '#686a70' : PANEL, 2)
        const plate = objects.some((r) => r.kind === 'labware')
        if (plate) {
          box(x + 9, cy + 6, 93, 62, '#f0f2f2', 5)
          for (let well = 0; well < 96; well++) {
            box(x + 16 + (well % 12) * 6.8, cy + 11 + Math.floor(well / 12) * 6.8, 4.4, 4.4, '#b3b8bd', 2)
          }
        } else if (objects.length) {
          p.multi(objects[0].label, x + 55, cy + 37, 98, 14, hasModule ? WHITE : INK, 600, 3, 'center')
        }
      }
    }
    for (let i = 0; i < 4; i++) label(String(i + 1), 363 + 111 * i, top + 322, 18, INK, 600, 40, 'center')
  })
}

export function details(p: Painter, v: ProtocolView, a: CatalogNav, tab: number) {
  const { t, label, box, add, glyph, button, mark, pin } = p
  const missing = v.rows.filter((r) => hardware(r) && !r.match).length
  const warning = missing > 0 || !v.supported
  const badge = !v.supported
    ? t('Analysis required', '需要重新分析')
    : missing
      ? t('Missing hardware (' + missing + ')', '缺少硬件（' + missing + '）')
      : t('All hardware attached', '硬件已就绪')
  const color = warning ? AMBER : DARK_GREEN
  box(104, 32, Math.min(642, p.width(badge, 22) + 68), 44, warning ? YELLOW : GREEN, 22)
  mark(132, 54, !warning, 24, color)
  label(badge, 152, 54, 22, color, 600, 570)
  glyph('back', 52, 82, 48)
  add(0, 16, 94, 132, a.back)
  label(v.title, 104, 108, 40, INK, 700, 690)
  button(t('Start setup', '开始准备'), 818, 52, 166, 60, a.start)
  let x = 40
  const tabs = [
    t('Summary', '概览'),
    t('Parameters', '参数'),
    t('Hardware', '硬件'),
    t('Labware', '耗材'),
    t('Liquids', '液体'),
    t('Deck', '甲板'),
  ]
  tabs.forEach((s, i) => {
    if (i === 1 && !v.params.length) return
    const w = [149, 168, 150, 137, 123, 100][i]
    button(s, x, 164, w, 60, () => a.details(i), i === tab ? PURPLE : LILAC, i === tab ? WHITE : INK, 22, 16)
    x += w + 8
  })
  if (tab === 0) {
    label(t('Author: ', '作者：') + v.author, 40, 271, 22, INK, 600, 944)
    p.lines(v.description, 944, 22, 400, 3).forEach((s, i) => label(s, 40, 302 + i * 28, 22, INK, 400, 944))
    const info = t('Protocol API ', '协议 API ') + v.api
    box(40, 378, p.width(info, 22, 400) + 24, 44, PANEL, 4)
    label(info, 52, 400, 22, MUTED, 400)
    box(40, 472, 468, 80, PALE)
    pin(86, 512, BLUE)
    label(v.pinned ? t('Unpin protocol', '取消置顶') : t('Pin protocol', '置顶协议'), 117, 512)
    add(40, 472, 468, 80, () => a.send({ type: 'pin' }))
    box(516, 472, 468, 80, PANEL)
    glyph('lock', 562, 512, 32, GREY)
    label(t('Delete protocol', '删除协议'), 593, 512, 28, GREY)
  } else if (tab === 1) parameterTable(p, v, true)
  else if (tab === 2)
    table(
      p,
      [t('Location', '位置'), t('Hardware', '硬件')],
      [418, 494],
      v.rows.filter((r) => r.part && hardware(r)).map((r) => [mount(r.slot, t), r.label]),
    )
  else if (tab === 3) {
    const counts = new Map<string, number>()
    v.rows
      .filter((r) => r.part && !hardware(r))
      .forEach((r) => counts.set(r.label, (counts.get(r.label) ?? 0) + 1))
    table(
      p,
      [t('Labware Name', '耗材名称'), t('Quantity', '数量')],
      [802, 110],
      Array.from(counts, ([name, n]) => [name, String(n)]),
    )
  } else if (tab === 4)
    table(
      p,
      [t('Liquid Name', '液体名称')],
      [912],
      v.liquids.map((l) => [l]),
      248,
      true,
    )
  else deck(p, v)
}
