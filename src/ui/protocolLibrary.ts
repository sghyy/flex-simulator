import { night } from './consoleTheme.ts'
import { locale, t } from '../i18n.ts'
import type { ProtocolEntry, Preparation } from '../flex/playback/library.ts'
import type { FilePlayback } from '../flex/playback/player.ts'
import { hardwareRows } from '../flex/playback/requirements.ts'
import { heads } from '../flex/runtime/assembly.ts'
import type { PlaybackTools as Tools } from './hudTypes.ts'
import { partName, slotTitle } from './sceneText.ts'

const { ink: white, muted: dim, accent: aqua, warning: amber } = night
const shortTime = (ms: number) => {
  if (ms > 0 && ms < 1000) return Math.round(ms) + ' ms'
  const seconds = Math.floor(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
const date = (ms: number) => new Date(ms).toLocaleDateString(locale())
const summary = (e: ProtocolEntry) =>
  [e.steps + t(' 步', e.steps === 1 ? ' step' : ' steps'), '≈ ' + shortTime(e.durationMs), e.stop && t('停止于 #', 'Stops at #') + e.stop.step]
    .filter(Boolean).join('  ·  ')

function fit(value: string, max: number, size: number) {
  let width = 0, result = ''
  for (const ch of value) {
    width += (ch.charCodeAt(0) > 255 ? 1 : .57) * size
    if (width > max) return result.slice(0, -1) + '…'
    result += ch
  }
  return result
}

type Info = { label: string; value: string; color?: string }

function information(entry: ProtocolEntry, check: Preparation): Info[] {
  const rows: Info[] = []
  const devices = hardwareRows(entry, check)
  const location = (slot: string, part?: string) => part && heads.includes(part)
    ? t('左右安装位', 'Both mounts') : slotTitle(slot)
  if (entry.stop) rows.push({ label: t('回放限制', 'Playback limit'), value: entry.stop.issue, color: amber })
  for (const p of check.problems) {
    const need = p.expected ? partName(p.expected) : t('空闲板位', 'Free slot')
    const actual = p.actual ? partName(p.actual) : t('空置', 'Empty')
    const from = p.actualSlot ? slotTitle(p.actualSlot) + ' · ' : ''
    rows.push({ label: location(p.slot, p.expected), value: from + actual + '  →  ' + need, color: amber })
  }
  const add = (label: string, value?: string, color?: string) => {
    if (value) rows.push({ label, value, color })
  }
  add(t('文件', 'File'), entry.filename)
  add(t('作者', 'Author'), entry.author)
  add(t('说明', 'Description'), entry.description)
  if (entry.createdAt) add(t('创建日期', 'Created'), date(Date.parse(entry.createdAt)))
  if (entry.lastUsed) add(t('最近使用', 'Last used'), date(entry.lastUsed))
  if (entry.hasParameters) add(t('参数', 'Parameters'), t('未定义', 'Undefined'))
  for (const {slot, part, problem} of devices) {
    if (part && !problem) add(location(slot, part), partName(part), aqua)
  }
  for (const ware of entry.labware) {
    const phase = ware.initial ? t('初始', 'Initial') : t('中途', 'Later')
    const slot = ware.offDeck ? t('板外', 'Off deck') : ware.slot
    add([phase, slot].filter(Boolean).join(' · '), ware.name)
  }
  for (const item of entry.liquids ?? []) add(t('液体', 'Liquid'), item.name)
  return rows
}

// The panel uses the same HUD canvas, hit regions and accessibility labels as
// playback. No file contents or hardware rules are interpreted here.
export function protocolLibrary(player: FilePlayback, w: number, h: number, p: Tools): void {
  const c = player.catalog
  if (!c) return
  const { surfaceBox, box, text, add } = p
  const { library } = player
  const short = h < 440, narrow = w < 520
  const margin = short ? 8 : 14
  const width = Math.min(w - 2 * margin, 654)
  const detail = c.id && player.onboard.detail(c.id)
  const items = library.entries.filter(e => c.tab === 'all' || (c.tab === 'recent' ? e.lastUsed :
    c.tab === 'builtin' ? e.builtin : !e.builtin))
  const metadata = detail ? information(detail.entry, detail.check) : []
  const natural = c.remove ? 280 : detail ? 208 + Math.max(4, metadata.length) * 36
    : 173 + Math.max(2, items.length) * 72
  const height = Math.min(h - 2 * margin, 565, natural)
  const pad = narrow ? 14 : 21
  const left = (w - width) / 2, top = (h - height) / 2
  const x = left + pad, y = top + (short ? 9 : 16)
  const right = left + width - pad, inner = right - x
  const bottom = top + height - (short ? 9 : 16)
  const change = (update: Partial<typeof c>) => {
    if (!c.busy) {
      Object.assign(c, { message: undefined }, update)
      player.repaint()
    }
  }
  const back = () => change({ id: undefined, page: 0, remove: false })
  const button = (label: string, bx: number, by: number, bw: number, click: () => void,
    style: 'plain' | 'accent' | 'danger' | 'disabled' = 'plain', caption = label, bh = 38) => {
    const enabled = !c.busy && style !== 'disabled'
    const hot = enabled && add(label, bx, by, bw, bh, click)
    const [bg, ink] = !enabled ? ['#1c3042', '#879cac']
      : style === 'danger' ? [hot ? '#74434a' : '#4a303d', '#ffb5a9']
      : style === 'accent' ? [hot ? '#b9f8e8' : aqua, '#103435']
      : [hot ? night.hot : night.tile, white]
    box(bx, by, bw, bh, 10, bg)
    if ((caption === '×' || (caption === '‹' && label === t('返回列表', 'Back to protocols'))) && p.glyph)
      return p.glyph(caption === '×' ? 'close' : 'back', bx + bw / 2, by + bh / 2, 18, ink)
    text(caption, bx + bw / 2, by + bh / 2, caption.length === 1 ? 20 : 13, ink, 650, 'center', bw - 9)
  }
  function pages(length: number, start: number, end: number, row: number) {
    const count = Math.max(1, Math.floor((end - start) / row))
    const total = Math.max(1, Math.ceil(length / count))
    const page = Math.min(c!.page, total - 1)
    if (total > 1) {
      button(t('上一页', 'Previous page'), right - 130, end + 3, 36, () => change({ page: page - 1 }),
        page ? 'plain' : 'disabled', '‹', 34)
      text((page + 1) + ' / ' + total, right - 65, end + 20, 12, dim, 600, 'center', 54)
      button(t('下一页', 'Next page'), right - 36, end + 3, 36, () => change({ page: page + 1 }),
        page + 1 < total ? 'plain' : 'disabled', '›', 34)
    }
    return { first: page * count, count, available: inner - (total > 1 ? 143 : 0) }
  }
  box(0, 0, w, h, 0, '#06101e73')
  surfaceBox(left, top, width, height, 20, true)
  box(left, top, width, height, 20, '#102235f5', night.outline)
  const busy = t('处理中…', 'Working…')
  const storage = library.persistent ? t('保存在本机浏览器', 'Stored in this browser') : t('本次会话可用', 'Session only')
  if (!detail) {
    p.glyph?.('files', x + 12, y + 19, 23, aqua)
    text(t('协议库', 'Protocols'), x + 35, y + 19, 20, white, 650, 'left', inner - 202)
    button(t('导入分析 JSON', 'Import analysis JSON'), right - 161, y, 115, () => player.pick(), 'accent',
      t('＋ 导入 JSON', '＋ Import JSON'))
    button(t('关闭协议库', 'Close library'), right - 38, y, 38, () => player.showLibrary(false), 'plain', '×')
    const tabs = [
      ['all', t('全部', 'All')], ['recent', t('最近使用', 'Recent')],
      ['builtin', t('内置', 'Built-in')], ['mine', t('我的导入', 'Imported')],
    ] as const
    const tw = Math.min(110, inner / tabs.length)
    const ty = y + (short ? 38 : 45)
    box(x, ty + 40, inner, 1, 0, night.outline)
    tabs.forEach(([tab, label], i) => {
      const tx = x + tw * i
      const hot = !c.busy && add(label, tx, ty, tw, 41, () => change({ tab, page: 0 }))
      if (hot) box(tx, ty + 4, tw, 32, 8, night.tile)
      if (tab === c.tab) box(tx + 10, ty + 39, tw - 20, 3, 1.5, aqua)
      text(label, tx + tw / 2, ty + 20, 13, c.tab === tab ? aqua : hot ? white : dim, 600)
    })
    const rows = items
    const start = ty + (short ? 46 : 56), end = bottom - 38
    const row = short ? 54 : 72
    const { first, count, available } = pages(rows.length, start, end, row)
    if (!rows.length) {
      const center = (start + end) / 2
      text(c.tab === 'recent' ? t('尚无使用记录', 'No recent protocols') : t('尚未导入协议', 'No imports yet'),
        w / 2, center - 12, 16, white, 600)
      text(t('可导入已完成分析的 Flex JSON 文件', 'Import a completed Flex analysis JSON'),
        w / 2, center + 14, 13, dim, 400, 'center', inner)
    }
    const titles = new Map<string, number>()
    for (const row of rows) titles.set(row.title, (titles.get(row.title) ?? 0) + 1)
    rows.slice(first, first + count).forEach((entry, i) => {
      const cy = start + row * i, rh = row - 5
      const duplicate = titles.get(entry.title)! > 1
      const title = duplicate ? '#' + (first + i + 1) + '  ' + entry.title : entry.title
      const hot = !c.busy && add(title, x, cy, inner, rh, () => change({ id: entry.id, page: 0 }))
      box(x, cy, inner, rh, 11, hot ? night.hot : night.tile)
      const icon = p.glyph ? 46 : 0
      if (p.glyph) {
        box(x + 11, cy + rh / 2 - 18, 36, 36, 9, '#132b40')
        p.glyph('file', x + 29, cy + rh / 2, 20, entry.stop ? amber : aqua)
      }
      const label = entry.builtin ? t('内置', 'Built-in') : t('已导入', 'Imported')
      const titleWidth = inner - icon - (narrow ? 56 : 176)
      text(fit(title, titleWidth, 15), x + 12 + icon, cy + rh / 2 - 10, 15, white, 650, 'left', titleWidth)
      const source = duplicate && !entry.builtin ? fit(entry.filename, narrow ? 108 : 180, 12) : label
      text(fit([source, summary(entry)].join(narrow ? ' · ' : '  ·  '), titleWidth, 11), x + 12 + icon, cy + rh / 2 + 11,
        12, entry.stop ? amber : dim, 500, 'left', titleWidth)
      if (!narrow) text(entry.lastUsed ? date(entry.lastUsed) : t('未使用', 'Not played'),
        right - 41, cy + rh / 2, 13, dim, 500, 'right', 105)
      text('›', right - 20, cy + rh / 2, 22, hot ? aqua : dim)
    })
    const note = c.busy ? busy : c.message || rows.length + t(' 条  ·  ', rows.length === 1 ? ' entry  ·  ' : ' entries  ·  ') + storage
    text(fit(note, available, 12), x, end + 20, 12, c.message || !library.persistent ? amber : dim,
      500, 'left', available)
    return
  }

  const { entry, check } = detail
  const half = (inner - 9) / 2
  if (c.remove && !entry.builtin) {
    text(t('从协议库移除？', 'Remove from library?'), w / 2, h / 2 - 76, 20, white, 650)
    text(fit(entry.title, inner, 16), w / 2, h / 2 - 31, 16, amber, 600, 'center', inner)
    text(t('仅移除本机副本，原始文件不受影响。', 'Only this browser’s copy will be removed.'),
      w / 2, h / 2 + 2, 13, dim, 500, 'center', inner)
    const remove = async () => {
      if (c.busy) return
      change({ busy: true })
      const removed = await library.remove(entry.id)
      c.busy = false
      if (removed) back()
      else change({ remove: false, message: t('移除失败，请重试', 'Removal failed. Please retry.') })
    }
    button(t('取消移除', 'Keep protocol'), x, h / 2 + 49, half, () => change({ remove: false }))
    button(t('确认移除', 'Remove protocol'), right - half, h / 2 + 49, half, remove, 'danger')
    return
  }
  button(t('返回列表', 'Back to protocols'), x, y, 38, back, 'plain', '‹')
  const space = inner - (entry.builtin ? 94 : 178)
  text(fit(entry.title, space, 17), x + 49, y + 19, 17, white, 650, 'left', space)
  if (!entry.builtin) button(t('移除', 'Remove'), right - 118, y, 72, () => change({ remove: true }), 'danger')
  button(t('关闭协议库', 'Close library'), right - 38, y, 38, () => player.showLibrary(false), 'plain', '×')
  const match = check.ready ? t('配置匹配', 'Hardware matched')
    : check.problems.length + t(' 处配置差异', check.problems.length === 1 ? ' hardware difference' : ' hardware differences')
  const line = match + '  ·  ' + summary(entry)
  const my = y + (short ? 54 : 62)
  box(x, my - 4, 8, 8, 4, check.ready ? aqua : amber)
  text(fit(line, inner - 16, 13), x + 16, my, 13, check.ready ? aqua : amber, 600, 'left', inner - 16)
  const start = y + (short ? 71 : 85), end = bottom - 88, row = short ? 30 : 36
  const rows = metadata
  const { first, count, available } = pages(rows.length, start, end, row)
  rows.slice(first, first + count).forEach((info, i) => {
    const cy = start + i * row, labelWidth = Math.min(148, inner * .33)
    const vw = inner - labelWidth - 13
    box(x, cy, inner, 1, 0, '#294056')
    text(fit(info.label, labelWidth - 8, 12), x, cy + row / 2, 12, dim, 500, 'left', labelWidth - 8)
    text(fit(info.value, vw, 13), x + labelWidth, cy + row / 2, 13, info.color ?? white, 500, 'left', vw)
  })
  const note = c.busy ? busy : c.message || (!library.persistent && !entry.builtin ? storage :
    t('退出回放后恢复原配置', 'Your setup returns on exit'))
  text(fit(note, available, 12), x, end + 20, 12, c.message || (!entry.builtin && !library.persistent) ? amber : dim,
    500, 'left', available)
  button(t('临时预览', 'Simulate setup'), x, bottom - 42, half, () => void player.previewEntry(entry.id, 'simulate'),
    check.ready ? 'plain' : 'accent', undefined, 42)
  button(t('使用当前配置', 'Use current setup'), right - half, bottom - 42, half,
    () => void player.previewEntry(entry.id, 'verify'), check.ready ? 'accent' : 'disabled', undefined, 42)
}
