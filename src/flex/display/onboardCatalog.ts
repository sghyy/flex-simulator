import type { ProtocolEntry, Preparation } from '../playback/library.ts'
import { fixtureLabel, instrumentLabel } from './messages.ts'
import { clock } from './onboardRun.ts'
import {
  type Painter, AMBER, DARK_GREEN, GREEN, GREY, INK, LILAC, MUTED, PALE,
  PANEL, PURPLE, WHITE, YELLOW, stamp,
} from './protocolPaint.ts'

export type DetailTab = 'summary' | 'parameters' | 'hardware' | 'labware' | 'liquids' | 'deck'
export type Strategy = 'verify' | 'simulate'
type CatalogNav = {
  back(): void
  tab(tab: DetailTab): void
  setup(): void
  choose(strategy: Strategy): void
  start(): void
}

export function catalogue(p: Painter, entries: readonly ProtocolEntry[], sort: number,
  order: (n: number) => void, open: (id: string) => void, recent: boolean) {
  const { t, box, label, add } = p
  const by = Math.abs(sort)
  if (recent) label(t('Recent protocols', '最近使用的协议'), 40, 167, 32)
  else {
    const titles = [t('Protocol Name', '协议名称'), t('Last Run', '上次运行'), t('Date Added', '添加日期')]
    titles.forEach((s, i) => {
      const x = [40, 539, 748][i]
      const active = by === i + 1
      const w = p.width(s, 22) + 64
      if (active) box(x, 140, w, 60, PALE)
      label(s, x + 16, 170, 22, active ? INK : MUTED)
      if (active) label(sort < 0 ? '↓' : '↑', x + w - 26, 168, 27, INK, 600, 30, 'center')
      add(x, 140, w, 60, () => order(active ? -sort : i === 0 ? 1 : -i - 1))
    })
  }
  const rows = recent ? entries : [...entries].sort((a, b) =>
    Math.sign(sort) * (by === 1 ? a.title.localeCompare(b.title)
      : by === 2 ? (a.lastUsed ?? 0) - (b.lastUsed ?? 0) : a.importedAt - b.importedAt))
  p.list(216, 384, 84 * rows.length + 16, start => {
    for (let i = Math.floor((216 - start) / 84); i < rows.length; i++) {
      const e = rows[i]
      const y = start + 84 * i
      if (y >= 600) break
      box(40, y, 944, 76, PANEL)
      p.multi(e.title.slice(0, 180), 56, y + 38, 476, 22)
      label(e.lastUsed ? stamp(e.lastUsed) : t('No run history', '无运行历史'), 555, y + 38, 22, MUTED, 400, 185)
      label(e.builtin ? t('Built-in', '内置') : stamp(e.importedAt), 764, y + 38, 22, MUTED, 400, 182)
      p.glyph('next', 958, y + 38)
      add(40, y, 944, 76, () => open(e.id))
    }
  })
}

function slotName(p: Painter, slot?: string) {
  if (!slot) return '—'
  if (slot === 'left') return p.t('Left mount', '左侧安装位')
  if (slot === 'right') return p.t('Right mount', '右侧安装位')
  if (slot === 'extension') return p.t('Extension mount', '扩展安装位')
  return slot
}

function partName(p: Painter, part?: string) {
  if (!part) return p.t('Empty', '空置')
  const lang = p.t('en-US', 'zh-CN') === 'en-US' ? 'en-US' : 'zh-CN'
  if (part === 'grip') return instrumentLabel('Flex Gripper', lang)
  const match = /^(single|eight|head)(\d+)$/.exec(part)
  if (!match) return fixtureLabel(part, lang)
  const channels = match[1] === 'single' ? 1 : match[1] === 'eight' ? 8 : 96
  return instrumentLabel('Flex ' + channels + '-Channel ' + match[2] + ' µL', lang)
}

type Item = { name: string; location?: string; note?: string; warning?: boolean; color?: string }
function table(p: Painter, columns: string[], rows: Item[]) {
  const { box, label } = p
  columns.forEach((s, i) => label(s, [64, 536, 754][i], 263, 20, MUTED, 400))
  if (!rows.length) label(p.t('No items', '无项目'), 512, 406, 28, GREY, 600, 512, 'center')
  p.list(288, 312, rows.length * 76 + 12, start => {
    for (let i = Math.floor((288 - start) / 76); i < rows.length; i++) {
      const y = start + i * 76
      if (y >= 600) break
      const row = rows[i]
      box(40, y, 944, 68, row.warning ? YELLOW : PANEL)
      if (row.color) box(64, y + 18, 32, 32, row.color, 16)
      const pad = row.color ? 52 : 0
      p.multi(row.name.slice(0, 200), 64 + pad, y + 34, (columns.length === 1 ? 896 : 450) - pad, 21, INK, 600)
      if (row.location) label(row.location, 536, y + 34, 21, MUTED, 400, 200)
      if (row.note) p.multi(row.note.slice(0, 100), 754, y + 34, 214, 20, row.warning ? AMBER : MUTED)
    }
  })
}

function deck(p: Painter, entry: ProtocolEntry) {
  const slots = new Map<string, string[]>()
  function add(slot: string, name: string) {
    const stack = slots.get(slot) ?? []
    stack.push(name)
    slots.set(slot, stack)
  }
  for (const item of entry.hardware) add(item.slot, partName(p, item.part))
  for (const item of entry.labware) {
    if (item.initial && !item.offDeck && item.slot) add(item.slot, item.name.slice(0, 100))
  }
  p.label(p.t('Initial deck layout', '初始甲板布局'), 40, 265, 22, MUTED, 400)
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
    const slot = 'ABCD'[row] + (col + 1)
    const x = 40 + col * 238, y = 291 + row * 73
    const stack = slots.get(slot)
    p.box(x, y, 230, 65, stack ? PALE : '#e9ebed', 8)
    p.label(slot, x + 12, y + 33, 18, stack ? INK : GREY)
    if (stack) p.multi(stack.join(' + '), x + 50, y + 33, 172, 17)
  }
}

export function details(p: Painter, e: ProtocolEntry, check: Preparation, a: CatalogNav, tab: DetailTab) {
  const { t, box, label } = p
  p.glyph('back', 52, 82, 48)
  p.add(0, 20, 96, 124, a.back)
  const ready = check.ready && !e.stop
  const state = e.stop ? t('Partial playback', '仅部分可回放')
    : ready ? t('Ready to run', '可运行') : t('Hardware required', '需要配置硬件')
  box(104, 26, p.width(state, 22) + 68, 44, ready ? GREEN : YELLOW, 22)
  p.mark(130, 48, ready, 24)
  label(state, 152, 48, 22, ready ? DARK_GREEN : AMBER)
  label(e.title.slice(0, 180), 104, 108, 40, INK, 700, 680)
  p.button(t('Start setup', '开始准备'), 812, 52, 172, 60, a.setup)
  const tabs: [DetailTab, string, number][] = [['summary', t('Summary', '摘要'), 146]]
  if (e.hasParameters) tabs.push(['parameters', t('Parameters', '参数'), 164])
  tabs.push(['hardware', t('Hardware', '硬件'), 146], ['labware', t('Labware', '耗材'), 134],
    ['liquids', t('Liquids', '液体'), 121], ['deck', t('Deck', '甲板'), 100])
  let x = 40
  for (const [key, text, width] of tabs) {
    const selected = tab === key
    p.button(text, x, 164, width, 60, () => a.tab(key), selected ? PURPLE : LILAC, selected ? WHITE : INK)
    x += width + 8
  }
  if (tab === 'parameters' && e.hasParameters) {
    label(t('Undefined parameters', '未定义参数'), 40, 285, 28)
  } else if (tab === 'hardware') {
    const rows = e.hardware.map(({ part, slot }) => {
      const problem = check.problems.find(item => item.slot === slot)
      return { name: partName(p, part), location: slotName(p, slot), warning: !!problem,
        note: problem ? partName(p, problem.actual) : t('Matched', '已匹配') }
    })
    // A conflict can also be caused by an occupied slot that should be empty.
    for (const problem of check.problems) if (!e.hardware.some(h => h.slot === problem.slot)) {
      rows.push({ name: partName(p, problem.expected), location: slotName(p, problem.slot),
        note: partName(p, problem.actual), warning: true })
    }
    table(p, [t('Required hardware', '所需硬件'), t('Location', '位置'), t('On robot', '当前配置')], rows)
  } else if (tab === 'labware') {
    table(p, [t('Labware', '耗材'), t('Location', '位置'), t('Loading', '加载时机')], e.labware.map(item => ({
      name: item.name, location: item.offDeck ? t('Off deck', '甲板外') : slotName(p, item.slot),
      note: item.initial ? t('At start', '初始加载') : t('During run', '运行期间'),
    })))
  } else if (tab === 'liquids') {
    table(p, [t('Liquid name', '液体名称')], (e.liquids ?? []).map(item => ({ name: item.name, color: item.color })))
  } else if (tab === 'deck') deck(p, e)
  else {
    const fields = [
      [t('Author', '作者'), e.author ?? '—'],
      [t('Steps', '步骤'), String(e.steps)],
      [t('Est. duration', '预计时长'), clock(e.durationMs)],
      [t('Source', '来源'), e.filename],
    ]
    if (e.createdAt) fields.push([t('Created', '创建日期'), e.createdAt])
    const rows = p.lines((e.description || t('No description', '无描述')).slice(0, 1000), 922, 24, 400, 20)
    p.list(252, 348, rows.length * 34 + fields.length * 56 + 48, start => {
      rows.forEach((s, i) => label(s, 40, start + 20 + i * 34, 24, INK, 400, 940))
      fields.forEach(([name, value], i) => {
        const y = start + rows.length * 34 + 52 + i * 56
        p.box(40, y - 28, 944, 1, PANEL, 0)
        label(name, 40, y, 22, MUTED, 400)
        label(value.slice(0, 160), 304, y, 22, INK, 600, 680)
      })
    })
  }
}

export function setup(p: Painter, e: ProtocolEntry, check: Preparation, a: CatalogNav, strategy: Strategy) {
  const { t, box, label } = p
  const verify = strategy === 'verify'
  const blocked = verify && !check.ready
  label(t('Protocol setup', '运行准备'), 40, 51, 32, INK, 700)
  label(e.title.slice(0, 180), 40, 96, 28, MUTED, 600, 680)
  p.circle(818, 82, 100, 'stop', a.back)
  p.circle(934, 82, 100, 'play', blocked ? undefined : a.start)
  for (const mode of ['verify', 'simulate'] as const) {
    const active = mode === strategy
    const name = mode === 'verify' ? t('Use current hardware', '使用当前配置') : t('Simulate setup', '临时模拟配置')
    p.button(name, mode === 'verify' ? 40 : 516, 164, 468, 64, () => a.choose(mode),
      active ? PURPLE : LILAC, active ? WHITE : INK, 24)
  }
  const info = blocked ? t('Check hardware requirements before starting.', '开始前请核对所需硬件。')
    : verify ? t('Your hardware matches the protocol.', '当前硬件符合要求。')
      : t('Your original configuration will be restored on exit.', '退出回放后将恢复原配置。')
  label(info, 40, 265, 22, blocked ? AMBER : MUTED, 400, 944)
  const rows: [DetailTab, string, string][] = [
    ['hardware', t('Hardware', '硬件'), blocked ? t('Needs attention', '需调整') : String(e.hardware.length)],
    ['labware', t('Labware', '耗材'), String(e.labware.length)],
    ['deck', t('Deck layout', '甲板布局'), t('View', '查看')],
  ]
  if (e.stop) rows.unshift(['summary', t('Playback stops at step ', '回放将在此步骤停止 ') + e.stop.step, e.stop.issue])
  p.list(300, 300, rows.length * 92 + 12, start => {
    rows.forEach(([tab, name, note], i) => {
      const warning = (tab === 'hardware' && blocked) || tab === 'summary'
      const y = start + i * 92
      box(40, y, 944, 84, warning ? YELLOW : PANEL)
      if (warning) p.mark(84, y + 42, false)
      label(name, warning ? 119 : 66, y + 42, 26, INK, 600, 410)
      label(note.slice(0, 180), 914, y + 42, 22, warning ? AMBER : MUTED, 400, 410, 'right')
      p.glyph('next', 953, y + 42)
      p.add(40, y, 944, 84, () => a.tab(tab))
    })
  })
}
