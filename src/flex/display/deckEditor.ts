import type { Assembly } from '../runtime/assembly'
import type { InstallPart } from '../runtime/deckConfiguration'
import { resolveDeckEdit, hardwareChoices, reviewRemoval, type Review, type DeckControls } from './deck'
import { drawDeckMap } from './deckMap'
import { partLabel, reviewItems } from './deckReview'
import { messages, type DisplayLanguage } from './messages'
import { setupCode } from './setupCode'

type Step = 'categories' | 'modules' | 'fixtures' | 'chutes'
type Dialog =
  | { kind: 'setup' }
  | { kind: 'options'; slot: string; step: Step; state: Assembly }
  | { kind: 'confirm'; review: Review; state: Assembly; offset: number }
type Hit = { x: number; y: number; w: number; h: number; run: () => void }
type Row = { title: string } & ({ next: Step; part?: never } | { part: InstallPart; next?: never })

const ink = '#16212d'
const white = '#fff'
const gray = '#4a4c4e'
const line = 28
const x = 147
const width = 730
const inset = 32
const left = x + inset
const right = x + width - inset
const textWidth = right - left

// 10.1.0 supplies the category names and model names in English in both locales.
// This simulator allows selecting a virtual module before connecting its USB.
const modelNames: Partial<Record<InstallPart, string>> = {
  magnetic: 'Magnetic Block GEN1',
  cycler: 'Thermocycler Module GEN2',
  temperature: 'Temperature Module GEN2',
  shaker: 'Heater-Shaker Module GEN1',
  reader: 'Absorbance Plate Reader Module GEN1',
  stacker: 'Flex Stacker Module GEN1',
  vacuum: 'Vacuum Module GEN1',
}
const copy = {
  'en-US': {
    instructions: 'Setup Instructions',
    save: 'Save',
    setup: 'Deck fixture setup instructions',
    first:
      "First, unscrew and remove the deck slot where you'll install a fixture. Then put the fixture in place and attach it as needed.",
    second:
      'For details on installing different fixture types, scan the QR code or search for “deck configuration” on support.opentrons.com',
    addTo: 'Add to ',
    description:
      'Choose an item below to add to your deck configuration. It will be referenced during protocol analysis.',
    select: 'Select options',
    confirmRemove: 'Remove hardware?',
    remove: 'Remove',
    keep: 'Keep',
    old: 'Remove',
    affected: (n: number) => (n === 1 ? '1 item will be removed' : n + ' items will be removed'),
    undo: 'You can undo this change after removal.',
    add: 'Add',
    trash: 'Trash bin',
    staging: 'Staging Area Slot',
    chute: 'Waste Chute',
    covered: 'Waste Chute with Cover',
  },
  'zh-CN': {
    instructions: '设置说明',
    save: '保存',
    setup: '甲板配置安装说明',
    first: '首先，拧松并移除计划安装模组的甲板。然后放置模组，并进行固定。',
    second:
      '有关安装不同类型固定装置的详细信息，请扫描二维码或在support.opentrons.com上搜索“deck configuration”',
    addTo: '添加到 ',
    description: '选择下面的一个对象添加到您的桌面配置中。它将在协议分析中被引用。',
    select: '选择选项',
    confirmRemove: '确认移除硬件？',
    remove: '移除',
    keep: '保留',
    old: '移除',
    affected: (n: number) => '将移除 ' + n + ' 件',
    undo: '移除完成后可以撤销本次操作。',
    add: '添加',
    trash: '垃圾桶',
    staging: '拓展板位',
    chute: '外置垃圾槽',
    covered: '带盖的外置垃圾槽',
  },
}

function rows(step: Step, slot: string, language: DisplayLanguage, state: Assembly): Row[] {
  const t = copy[language]
  const choices = hardwareChoices(state, slot)
  const rows: Row[] = []
  const has = (part: InstallPart) => choices.some((item) => item.part === part)
  function option(part: InstallPart, title = modelNames[part] ?? partLabel(part, language)) {
    if (has(part)) rows.push({ title, part })
  }
  switch (step) {
    case 'categories':
      if (choices.some(({ part }) => ['trash', 'staging', 'chute', 'chuteCovered'].includes(part)))
        rows.push({ title: 'Fixtures', next: 'fixtures' })
      if (choices.some(({ part }) => modelNames[part])) rows.push({ title: 'Modules', next: 'modules' })
      break
    case 'modules':
      // getModuleOptions offers the passive block first, then the paired
      // cycler and the remaining models in MODULE_FIXTURES_BY_MODEL order.
      for (const part of [
        'magnetic',
        'cycler',
        'shaker',
        'temperature',
        'reader',
        'stacker',
        'vacuum',
      ] as const)
        option(part)
      break
    case 'fixtures':
      option('trash', t.trash)
      option('staging', t.staging)
      if (has('chute')) rows.push({ title: 'Waste chute', next: 'chutes' })
      break
    case 'chutes':
      option('chute', t.chute)
      option('chuteCovered', t.covered)
      break
  }
  return rows
}

// This editor paints only the native 1024 x 600 device surface. Installation
// controls (camera, animation and USB selection) belong to the simulator.
export function createDeckEditor(ctx: CanvasRenderingContext2D) {
  let dialog: Dialog | null = null
  let maximum = 0
  const hits: Hit[] = []
  function close() {
    const active = dialog !== null
    dialog = null
    return active
  }
  function confirming() {
    return dialog?.kind === 'confirm'
  }
  function scroll(deltaY: number) {
    if (dialog?.kind !== 'confirm' || !Number.isFinite(deltaY)) return false
    const next = Math.min(maximum, Math.max(0, dialog.offset + deltaY))
    if (next === dialog.offset) return false
    dialog.offset = next
    return true
  }
  function font(size = 22, weight = 600) {
    ctx.font = weight + ' ' + size + 'px "Public Sans", "Microsoft YaHei UI", "PingFang SC", sans-serif'
  }
  function text(value: string, x: number, y: number, color = ink, align: CanvasTextAlign = 'left') {
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    ctx.fillStyle = color
    ctx.fillText(value, x, y)
  }
  function rect(x: number, y: number, w: number, h: number, color: string, radius = 12) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, radius)
    ctx.fill()
  }
  function info(cx: number, cy: number, r: number, color: string) {
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    rect(cx - 1.4, cy - 1.2, 2.8, r * 0.59, white, 0.5)
    rect(cx - 1.5, cy - r * 0.55, 3, 3, white, 1.5)
  }
  function button(title: string, end: number, cy: number, run?: () => void) {
    font()
    const w = Math.ceil(ctx.measureText(title).width) + 48
    rect(end - w, cy - 30, w, 60, run ? '#006cfa' : '#cbcccc', 30)
    text(title, end - w / 2, cy, run ? white : '#737578', 'center')
    if (run) hits.push({ x: end - w, y: cy - 30, w, h: 60, run })
    return end - w
  }
  function wrap(value: string, maxWidth: number) {
    font(22, 400)
    const lines: string[] = []
    let current = ''
    for (const word of value.match(/[A-Za-z0-9./]+|\s+|./gu) ?? []) {
      if (current && ctx.measureText(current + word).width > maxWidth) {
        lines.push(current.trimEnd())
        current = ''
      }
      current += current ? word : word.trimStart()
    }
    if (current) lines.push(current)
    return lines
  }
  function paragraph(lines: string[], y: number) {
    font(22, 400)
    lines.forEach((s, i) => text(s, left, y + (i + 0.5) * line))
    return y + lines.length * line
  }
  function modal(title: string, height: number, setup = false) {
    hits.length = 0
    const h = 100 + height + inset
    const y = (600 - h) / 2
    rect(0, 0, 1024, 600, '#16212d99', 0)
    ctx.save()
    ctx.shadowColor = '#16212d30'
    ctx.shadowBlur = 12
    ctx.shadowOffsetY = 4
    rect(x, y, width, h, white)
    ctx.restore()
    font(28, 700)
    if (setup) info(left + 16, y + 50, 13.3, ink)
    text(title, left + (setup ? 48 : 0), y + 50)
    ctx.beginPath()
    for (const direction of [1, -1]) {
      ctx.moveTo(right - 40, y + 50 - 12 * direction)
      ctx.lineTo(right - 16, y + 50 + 12 * direction)
    }
    ctx.strokeStyle = ink
    ctx.lineWidth = 3.5
    ctx.stroke()

    // A tap outside closes the dialog. Taps in unused content are absorbed.
    hits.push({ x: 0, y: 0, w: 1024, h: 600, run: close })
    hits.push({ x, y, w: width, h, run: () => {} })
    hits.push({ x: right - 56, y: y + 22, w: 56, h: 56, run: close })
    return y + 100
  }
  function drawSetup(t: (typeof copy)[DisplayLanguage]) {
    const a = wrap(t.first, 448)
    const b = wrap(t.second, 448)
    const y = modal(t.setup, Math.max(178, line * (a.length + b.length) + 12), true)
    paragraph(b, paragraph(a, y) + 12)
    const edge = (n: number) => Math.round((n * 178) / setupCode.length)
    ctx.fillStyle = '#000'
    setupCode.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] === '1')
          ctx.fillRect(right - 178 + edge(i), y + edge(j), edge(i + 1) - edge(i), edge(j + 1) - edge(j))
      }
    })
  }

  function drawReview(
    page: Extract<Dialog, { kind: 'confirm' }>,
    actions: DeckControls,
    language: DisplayLanguage,
  ) {
    const t = copy[language]
    const { review, state } = page
    const { position, part } = review
    const items = reviewItems(review, state, language)
    const removed = items.filter((i) => !i.keep).length
    const visible = Math.min(items.length, 3)
    const y = modal(t.confirmRemove, 296 + 37 * (visible - 1))
    const red = '#b82439'
    const summaryY = y + 13
    font(20, 400)
    text(t.affected(removed), left, summaryY)
    const top = summaryY + 25,
      rowHeight = visible === 1 ? 96 : visible === 2 ? 68 : 58,
      height = visible * rowHeight
    text(t.undo, left, top + height + 34, gray)
    maximum = Math.max(0, items.length * rowHeight - height)
    page.offset = Math.min(maximum, page.offset)
    const contentWidth = textWidth - (maximum ? 70 : 0)
    if (maximum) {
      const start = Math.floor(page.offset / rowHeight) + 1
      const end = Math.min(start + 2, items.length)
      text(start + '–' + end + ' / ' + items.length, right - 6, summaryY, gray, 'right')
      for (const direction of [-1, 1]) {
        const x = right - 56,
          y = top + (direction > 0 ? height - 64 : 0)
        const enabled = direction < 0 ? page.offset > 0 : page.offset < maximum
        rect(x, y, 56, 60, '#e9edf1', 20)
        ctx.strokeStyle = enabled ? ink : '#afbac5'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(x + 17, y + 30 - direction * 5)
        ctx.lineTo(x + 28, y + 30 + direction * 5)
        ctx.lineTo(x + 39, y + 30 - direction * 5)
        ctx.stroke()
        if (enabled) hits.push({ x, y, w: 56, h: 60, run: () => scroll(direction * rowHeight * 2) })
      }
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(left, top, contentWidth, height)
    ctx.clip()
    items.forEach(({ keep, slot, label }, i) => {
      const cy = top + (i + 0.5) * rowHeight - page.offset
      if (cy + rowHeight / 2 <= top || cy - rowHeight / 2 >= top + height) return
      rect(left, cy - rowHeight / 2 + 2, contentWidth, rowHeight - 4, '#f3f4f6', 9)
      font(visible > 1 ? 18 : 21)
      text(keep ? t.keep : t.old, left + 18, cy, keep ? '#13745a' : red)
      text(slot, left + 105, cy, gray)
      const max = contentWidth - 220
      const lines = wrap(label, max)
      font(visible > 1 ? 18 : 21)
      if (lines.length <= 1 || ctx.measureText(label).width <= max) {
        text(label, left + 203, cy)
      } else {
        const cut = Math.ceil(lines.length / 2)
        const split = [lines.slice(0, cut).join(' '), lines.slice(cut).join(' ')]
        ctx.fillStyle = ink
        split.forEach((line, i) => ctx.fillText(line, left + 203, cy - 11 + i * 22, max))
      }
    })
    ctx.restore()
    const center = 448 + 14 * (visible - 1)
    function decision(title: string, x: number, color: string, onTap: () => void) {
      rect(x, center - 33, 190, 66, color, 33)
      font()
      text(title, x + 95, center, color === '#e9e9e9' ? ink : white, 'center')
      hits.push({ x, y: center - 33, w: 190, h: 66, run: onTap })
    }
    decision(messages[language].cancel, 310, '#e9e9e9', close)
    decision(t.remove, 524, red, () => {
      close()
      if (state !== actions.assembly() || reviewRemoval(state, position)?.part !== part) return
      actions.start(resolveDeckEdit(state, position, 'remove', part))
    })
  }

  function drawOptions(
    page: Extract<Dialog, { kind: 'options' }>,
    actions: DeckControls,
    language: DisplayLanguage,
  ) {
    const { slot, step, state } = page
    const t = copy[language]
    const options = rows(step, slot, language, state)
    const lines = wrap(t.description, textWidth)
    const pitch = options.length === 5 ? 72 : options.length === 4 ? 84 : 100
    const rowHeight = pitch - 8
    const padding = Math.max(2, lines.length) * line + (options.length === 5 ? 16 : 40)
    const y = modal(t.addTo + 'Slot ' + slot, padding + options.length * pitch - 8)
    paragraph(lines, y)
    options.forEach(({ title, next, part }, i) => {
      const cy = y + padding + i * pitch + rowHeight / 2
      rect(left, cy - rowHeight / 2, textWidth, rowHeight, '#cbcccc')
      font()
      text(title, left + 24, cy)
      const run = () => {
        if (actions.assembly() !== state) return close()
        if (next) dialog = { kind: 'options', step: next, slot, state }
        else {
          close()
          actions.start(resolveDeckEdit(state, slot, 'install', part))
        }
      }
      button(next ? t.select : t.add, right - 24, cy, run)
    })
  }

  function paint(actions: DeckControls, language: DisplayLanguage, save: () => void, busy: boolean) {
    hits.length = 0
    const t = copy[language]
    const m = messages[language]
    ctx.save()
    font(38, 700)
    text(m.deck, 40, 62)
    const end = button(t.save, 984, 62, save) - 8
    const start = end - 68 - ctx.measureText(t.instructions).width
    info(start + 30, 62, 11.7, gray)
    text(t.instructions, start + 52, 62, gray)
    hits.push({
      x: start,
      y: 32,
      w: end - start,
      h: 60,
      run: () => {
        dialog = { kind: 'setup' }
      },
    })
    const state = actions.assembly()
    if (dialog && dialog.kind !== 'setup' && dialog.state !== state) close()
    drawDeckMap(ctx, state, language, (x, y, w, h, slot, op) => {
      hits.push({
        x,
        y,
        w,
        h,
        run: () => {
          if (actions.assembly() !== state) return
          if (op === 'remove') {
            const review = reviewRemoval(state, slot)
            if (review) dialog = { kind: 'confirm', state, review, offset: 0 }
          } else {
            const categories = rows('categories', slot, language, state)
            if (!categories.length) return
            // AddFixtureModal starts in moduleOptions only in column 2.
            const step = slot.endsWith('2') ? 'modules' : 'categories'
            dialog = { kind: 'options', slot, step, state }
          }
        },
      })
    })
    if (dialog?.kind === 'setup') drawSetup(t)
    if (dialog?.kind === 'options') drawOptions(dialog, actions, language)
    if (dialog?.kind === 'confirm') drawReview(dialog, actions, language)
    ctx.restore()
    if (busy) hits.length = 0
    return hits.reverse()
  }
  return { paint, close, scroll, confirming }
}
