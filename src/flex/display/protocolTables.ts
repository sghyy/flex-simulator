import type { ProtocolDetails, RecordedParameter } from '../playback/protocolDetails.ts'
import { drawDeck, drawWare } from './deckMap.ts'
import { AMBER, BLUE, DARK_GREEN, GREEN, GREY, INK, MUTED, PALE, PANEL, WHITE, YELLOW, type Painter } from './protocolPaint.ts'

type Column = [string, number]

export function table<T>(p: Painter, top: number, headers: Column[], rows: readonly T[],
  render: (row: T, center: number) => void, highlight?: (row: T) => boolean, height = 84) {
  for (const [title, x] of headers) p.label(title, x, top + 20, 20, MUTED)
  if (!rows.length) p.label(p.t('No items', '无项目'), 512, (top + 620) / 2, 26, GREY, 600, 512, 'center')
  const start = top + 46
  p.list(start, 600 - start, rows.length * height + 12, offset => {
    for (let i = Math.floor((start - offset) / height); i < rows.length; i++) {
      const y = offset + i * height
      if (y >= 600) break
      p.box(40, y, 944, height - 8, highlight?.(rows[i]) ? YELLOW : PANEL, 5)
      render(rows[i], y + (height - 8) / 2)
    }
  })
}

function format(p: Painter, param: RecordedParameter, value: RecordedParameter['value']) {
  if (value === undefined || value === '') return p.t('No data', '无数据')
  const choice = param.choices.find(c => c.value === value)
  if (!choice && typeof value === 'boolean') return value ? p.t('On', '开') : p.t('Off', '关')
  return ((choice?.name ?? String(value)) + (param.suffix ? ' ' + param.suffix : '')).slice(0, 160)
}

function range(p: Painter, param: RecordedParameter) {
  const { choices, type, min, max } = param
  if (type === 'csv_file') return p.t('N/A', '不适用')
  if (type === 'bool') return p.t('On / Off', '开 / 关')
  if (min !== undefined && max !== undefined) return min + ' – ' + max
  if (choices.length === 2) {
    const names = choices.map(c => c.name)
    if (names.every(n => Number.isFinite(Number(n)))) names.sort((a, b) => Number(a) - Number(b))
    return names.join(', ').slice(0, 160)
  }
  if (!choices.length) return '—'
  return choices.length + p.t(choices.length === 1 ? ' choice' : ' choices', ' 个选项')
}

export function parameters(p: Painter, rows: ProtocolDetails['parameters'], selected: boolean) {
  const { label, t, multi } = p
  if (!selected) {
    table(p, 242, [[t('Name', '名称'), 64], [t('Default value', '默认值'), 439], [t('Range', '范围'), 719]], rows, (param, y) => {
      multi(param.name.slice(0, 160), 64, y, 355, 22, INK, 600)
      multi(param.type === 'csv_file' ? t('File required', '需要文件') : format(p, param, param.default), 439, y, 254, 22, MUTED)
      multi(range(p, param), 719, y, 246, 22, MUTED)
    })
    return
  }
  p.box(40, 118, 944, 64, PALE, 8)
  p.glyph('lock', 74, 150, 25)
  label(t('Values are view only', '本次参数值仅供查看'), 104, 150, 22)
  table(p, 199, [[t('Name', '名称'), 64], [t('Value', '本次值'), 498]], rows, (param, y) => {
    const edited = param.value !== undefined && (param.type === 'csv_file' ||
      (param.default !== undefined && param.value !== param.default))
    multi(param.name.slice(0, 160), 64, y, 412, 22, INK, 600)
    multi(format(p, param, param.value), 498, y, edited ? 330 : 466, 22, MUTED)
    if (edited) {
      p.box(844, y - 19, 118, 38, GREEN, 19)
      label(t('Updated', '已更新'), 903, y, 19, DARK_GREEN, 600, 116, 'center')
    }
  })
}

export function labware(p: Painter, rows: ProtocolDetails['labware']) {
  table(p, 242, [[p.t('Labware name', '耗材名称'), 64], [p.t('Quantity', '数量'), 842]], rows, (item, y) => {
    drawWare(p, item, 64, y - 26, 78, 52)
    if (item.standard) p.mark(173, y, true, 24, BLUE, WHITE)
    const x = item.standard ? 198 : 168
    p.multi(item.name.slice(0, 160), x, item.lid ? y - 14 : y, 812 - x, 22, INK, 600, item.lid ? 1 : 2)
    if (item.lid) p.label(p.t('With ', '带 ') + item.lid.slice(0, 160), x, y + 16, 20, MUTED, 400, 812 - x)
    p.label(String(item.quantity), 842, y, 22)
  })
}

export function liquids(p: Painter, rows: ProtocolDetails['liquids']) {
  table(p, 242, [[p.t('Liquid name', '液体名称'), 64]], rows, (item, y) => {
    p.box(64, y - 20, 40, 40, '#16212d4a', 20)
    p.box(66, y - 18, 36, 36, item.color, 18)
    p.label(item.mixed ? p.t('Mixed', '混合液') : item.name.slice(0, 160), 124, item.description ? y - 14 : y, 22, INK, 600, 820)
    if (item.description) p.label(item.description.slice(0, 160), 124, y + 15, 20, MUTED, 400, 820)
  })
}

export function placementList(p: Painter, deck: ProtocolDetails['deck'], top: number,
  protocolLiquids: ProtocolDetails['liquids'] = []) {
  const { t, box, label } = p
  const height = 600 - top
  const groups = new Map<string, { slot: string; name: string; quantity: number }>()
  for (const item of deck.items) {
    const key = JSON.stringify([item.slot, item.name])
    const prev = groups.get(key)
    if (prev) prev.quantity++
    else groups.set(key, { slot: item.slot, name: item.name, quantity: 1 })
  }
  const rows = [...groups.values()]
  const hh = Math.min(338, height - 12)
  const y = top + (height - hh) / 2
  drawDeck(p, deck, 40, y, 500, hh)
  label(t('Initial deck layout', '初始甲板布局'), 576, top + 22, 21, MUTED)
  const itemHeight = Math.max(rows.length, 1) * 76
  const liquidHeight = protocolLiquids.length ? 54 + protocolLiquids.length * 64 : 0
  p.list(top + 50, height - 50, itemHeight + liquidHeight + 10, start => {
    if (!rows.length) label(t('No labware', '无耗材'), 576, start + 34, 22, GREY)
    for (let i = Math.floor((top + 50 - start) / 76); i < rows.length; i++) {
      const yy = start + i * 76
      if (yy >= 600) break
      const { slot, name, quantity } = rows[i]
      const tower = slot.endsWith(':tower')
      const pos = slot === 'offDeck' ? t('Off deck', '甲板外') : tower ? slot[0] + '4' : slot
      box(570, yy, 414, 68, PANEL, 6)
      const badge = pos.length > 2 ? 88 : 52
      box(582, yy + 14, badge, 40, WHITE, 5)
      label(pos, 582 + badge / 2, yy + 34, 18, tower ? AMBER : INK, 600, badge - 8, 'center')
      const prefix = (tower ? t('Stacker · ', '堆栈内 · ') : '') + (quantity > 1 ? quantity + ' × ' : '')
      p.multi(prefix + name.slice(0, 160), 596 + badge, yy + 34, 374 - badge, 19)
    }
    if (!protocolLiquids.length) return
    const first = start + itemHeight
    label(t('Protocol liquids', '协议液体'), 576, first + 26, 21, MUTED)
    for (let i = Math.max(0, Math.floor((top - first - 4) / 64)); i < protocolLiquids.length; i++) {
      const yy = first + 54 + i * 64
      if (yy >= 600) break
      const liquid = protocolLiquids[i]
      box(570, yy, 414, 56, PANEL, 6)
      box(594, yy + 14, 28, 28, liquid.color, 14)
      const name = liquid.mixed ? t('Mixed', '混合液') : liquid.name
      label(name.slice(0, 160), 644, yy + 28, 20, INK, 600, 320)
    }
  })
}
