import type { ProtocolEntry, Preparation } from '../playback/library.ts'
import { fixtureLabel, instrumentLabel } from './messages.ts'
import type { ProtocolDetails } from '../playback/protocolDetails.ts'
import { tools, heads } from '../runtime/assembly.ts'
import { hardwareRows } from '../playback/requirements.ts'
import { drawDeck } from './protocolDeck.ts'
import { placements, switchView, type DeckControls } from './protocolPlacements.ts'
import { labware, liquids, parameters, table } from './protocolTables.ts'
import {
  type Painter, AMBER, DARK_GREEN, GREEN, GREY, INK, LILAC, MUTED, PALE,
  PANEL, PURPLE, WHITE, YELLOW, stamp,
} from './protocolPaint.ts'

export type DetailTab = 'summary' | 'parameters' | 'hardware' | 'labware' | 'liquids' | 'deck'
  | 'values' | 'equipment' | 'fixtures' | 'placements'
export type Strategy = 'verify' | 'simulate'
type CatalogNav = DeckControls & {
  back(): void
  tab(tab: DetailTab): void
  setup(): void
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

function dateLabel(entry: ProtocolEntry, p: Painter) {
  if (entry.createdAt) return new Date(entry.createdAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
  if (!entry.builtin && entry.importedAt) return stamp(entry.importedAt)
  return entry.builtin ? p.t('Built-in', '内置') : p.t('No data', '无数据')
}

function summary(p: Painter, e: ProtocolEntry) {
  const { t, label } = p
  const heading = t('Author', '作者')
  const lines = (e.description || t('No summary', '暂无摘要')).slice(0, 3000)
    .split(/\r?\n/).flatMap(line => line ? p.lines(line, 938, 24, 400, 60) : [''])
  const date = t('Date added', '添加日期') + '  ' + dateLabel(e, p)
  p.list(252, 348, 154 + lines.length * 35, start => {
    label(heading, 40, start + 18, 24)
    const x = 58 + p.width(heading, 24)
    label((e.author ?? '—').slice(0, 200), x, start + 18, 24, INK, 400, 974 - x)
    lines.forEach((line, i) => label(line, 40, start + 74 + i * 35, 24, e.description ? INK : GREY, 400, 938))
    const top = start + 96 + lines.length * 35
    p.box(40, top, p.width(date, 20, 400) + 32, 42, PANEL, 8)
    label(date, 56, top + 21, 20, MUTED, 400)
  })
}

function actualName(p: Painter, issue: Preparation['problems'][number]) {
  const from = issue.actualSlot && issue.actualSlot !== issue.slot ? slotName(p, issue.actualSlot) + ' · ' : ''
  return from + partName(p, issue.actual)
}

function fixturesTable(p: Painter, e: ProtocolEntry, check: Preparation, a: CatalogNav) {
  const hardware = hardwareRows(e, check).filter(row => !tools.includes(row.slot))
  const { t, label, box } = p
  if (a.view.map) {
    const problems = new Set(hardware.filter(row => row.problem).map(row => row.slot))
    const fixtures = e.hardware.filter(item => !tools.includes(item.slot))
    drawDeck(p, { items: [], fixtures }, 40, 122, 944, 444, { problems })
  } else {
    table(p, 122, [[t('Deck hardware', '甲板硬件'), 64], [t('Location', '位置'), 404],
      [t('Status', '状态'), 592]], hardware, (row, y) => {
      p.multi(partName(p, row.part), 64, y, 314, 22, INK, 600)
      box(404, y - 22, 60, 44, WHITE, 6)
      label(row.slot, 434, y, 22, INK, 600, 58, 'center')
      p.mark(608, y, !row.problem, 28)
      if (row.problem) {
        const text = row.problem.kind === 'missing' ? t('Missing', '未安装')
          : t('On robot · ', '当前配置 · ') + actualName(p, row.problem)
        p.multi(text, 636, y, 324, 21, AMBER, 600)
      } else label(t('Ready', '已就绪'), 636, y, 22, DARK_GREEN)
    }, row => !!row.problem, 84, 114)
  }
  switchView(p, a)
}

function hardwareTable(p: Painter, rows: ReturnType<typeof hardwareRows>, tab: DetailTab) {
  const { label, t, box } = p
  const showActual = rows.some(row => row.problem)
  const headers: [string, number][] = [[t('Location', '位置'), 64], [t('Hardware', '硬件'), 312]]
  if (showActual) headers.push([t('On robot', '当前配置'), 714])
  table(p, tab === 'hardware' ? 242 : 122, headers, rows, (row, y) => {
    const location = row.part && heads.includes(row.part) ? t('Both mounts', '左右安装位') : slotName(p, row.slot)
    if (tools.includes(row.slot)) {
      p.pin(78, y)
      label(location, 106, y, 21, INK, 600, 183)
    } else {
      box(64, y - 21, 60, 42, WHITE, 6)
      label(location, 94, y, 22, INK, 600, 58, 'center')
    }
    p.multi(partName(p, row.part), 312, y, showActual ? 378 : 640, 22, INK, 600)
    if (showActual && row.problem) p.multi(actualName(p, row.problem), 714, y, 242, 21, AMBER)
    else if (showActual) p.mark(730, y, true, 28)
  }, row => !!row.problem)
}

function awaitingDetails(p: Painter, y: number) {
  p.label(p.t('Loading…', '正在加载…'), 512, y, 26, GREY, 400, 800, 'center')
}

export function details(p: Painter, e: ProtocolEntry, check: Preparation, a: CatalogNav, tab: DetailTab,
  info?: ProtocolDetails, strategy: Strategy = 'verify') {
  const { t, box, label } = p
  if (tab === 'values' || tab === 'equipment' || tab === 'fixtures' || tab === 'placements') {
    const titles = { values: t('Parameters', '参数'), equipment: t('Instruments', '工具'),
      fixtures: t('Deck hardware', '甲板硬件'), placements: t('Labware & liquids', '耗材和液体') }
    if (tab === 'placements' && info) return placements(p, info.deck, a)
    p.back(titles[tab], a.back)
    if (tab === 'fixtures') fixturesTable(p, e, check, a)
    else if (tab === 'equipment') hardwareTable(p, hardwareRows(e, check).filter(r => tools.includes(r.slot)), tab)
    else if (!info) awaitingDetails(p, 340)
    else if (tab === 'values') parameters(p, info.parameters, true)
    return
  }
  p.glyph('back', 52, 82, 48)
  p.add(0, 20, 96, 124, a.back)
  const ready = (check.ready || strategy === 'simulate') && !e.stop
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
  if (tab === 'summary') summary(p, e)
  else if (tab === 'hardware') hardwareTable(p, hardwareRows(e, check), tab)
  else if (!info) awaitingDetails(p, 390)
  else if (tab === 'parameters') parameters(p, info.parameters, false)
  else if (tab === 'labware') labware(p, info.labware)
  else if (tab === 'liquids') liquids(p, info.liquids)
  else drawDeck(p, info.deck, 40, 234, 944, 360)
}

export function setup(p: Painter, e: ProtocolEntry, check: Preparation, a: CatalogNav, strategy: Strategy,
  info?: ProtocolDetails) {
  const { t, box, label } = p
  const blocked = strategy === 'verify' && !check.ready
  label(t('Protocol setup', '运行准备'), 40, 51, 32, INK, 700)
  label(e.title.slice(0, 180), 40, 96, 28, MUTED, 600, 680)
  p.circle(818, 82, 100, 'stop', a.back)
  p.circle(934, 82, 100, 'play', blocked ? undefined : a.start)
  const note = blocked
    ? t('Check hardware or switch the setup mode in simulator settings.', '请核对硬件。也可在模拟器设置中切换配置方式。')
    : e.stop ? t('Playback stops at step ', '回放将在此步骤停止 ') + e.stop.step + ' · ' + e.stop.issue.slice(0, 100)
      : undefined
  if (note) {
    box(40, 152, 944, 60, YELLOW, 8)
    p.mark(75, 182, false, 27)
    p.multi(note, 106, 182, 854, 20, AMBER, 600)
  }
  const hardware = hardwareRows(e, check)
  const steps: { tab: DetailTab; name: string; value: string; warn?: boolean }[] = []
  if (e.hasParameters) steps.push({ tab: 'values', name: t('Parameters', '参数'), value: t('View only', '只读') })
  for (const equipment of [true, false]) {
    const rows = hardware.filter(row => tools.includes(row.slot) === equipment)
    const warn = blocked && rows.some(row => row.problem)
    steps.push({ tab: equipment ? 'equipment' : 'fixtures', warn,
      name: equipment ? t('Instruments', '工具') : t('Deck hardware', '甲板硬件'),
      value: warn ? t('Needs attention', '需调整') : rows.length ? String(rows.length) : t('None required', '无需配置') })
  }
  steps.push({ tab: 'placements', name: t('Labware & liquids', '耗材和液体'),
    value: a.view.confirmed ? t('Placements confirmed', '已确认摆放')
      : info ? t('View deck layout', '查看甲板布局') : t('Loading…', '正在加载…') })
  const top = note ? 228 : 160
  p.list(top, 600 - top, steps.length * 89 + 12, start => {
    steps.forEach(({ tab, name, value, warn }, i) => {
      const y = start + i * 89
      box(40, y, 944, 81, warn ? YELLOW : PANEL, 8)
      if (tab === 'values') p.glyph('lock', 84, y + 40, 30)
      else if (tab === 'placements') p.glyph('deck', 84, y + 40, 30)
      else p.mark(84, y + 40, !warn, 31)
      label(name, 120, y + 41, 26, INK, 600, 440)
      label(value, 914, y + 41, 22, warn ? AMBER : MUTED, 400, 342, 'right')
      p.glyph('next', 953, y + 41)
      p.add(40, y, 944, 81, () => a.tab(tab))
    })
  })
}
