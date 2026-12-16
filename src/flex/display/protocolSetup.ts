import type { ProtocolView, ProtocolParameter, ParameterValue } from '../runtime/protocolView.ts'
import {
  type Painter,
  type Actions,
  AMBER,
  BLUE,
  DARK_GREEN,
  GREEN,
  GREY,
  INK,
  MUTED,
  PALE,
  PANEL,
  WHITE,
  YELLOW,
  changed,
  valueLabel,
} from './protocolPaint.ts'
import { hardware, mount, parameterTable, table } from './protocolCatalog.ts'

export type SetupTab = 'parameters' | 'instruments' | 'modules' | 'offsets' | 'labware' | 'camera'
export type SetupNav = Actions & {
  select: (row: ProtocolParameter) => void
  back: () => void
  analyze: () => void
  step: (tab?: SetupTab) => void
  confirm: (step: SetupTab) => void
  confirmed: ReadonlySet<SetupTab>
  start: () => void
}

export function parameters(p: Painter, v: ProtocolView, a: SetupNav) {
  const { t, box, back, button, label, glyph, add, lines } = p
  back(t('Parameters', '参数'), a.back, 390)
  label(t('Restore default values', '恢复默认值'), 523, 62, 22, changed(v) ? INK : GREY, 600, 248)
  if (changed(v)) add(510, 32, 256, 60, () => a.open('reset'))
  button(t('Confirm values', '确认数值'), 779, 32, 205, 60, v.busy ? undefined : a.analyze)
  const items = v.params.map((row) => {
    const detail = lines(row.description, 610, 28, 400, 3)
    return { row, detail, height: 88 + detail.length * 36 }
  })
  p.list(
    124,
    476,
    items.reduce((h, i) => h + i.height + 8, 24),
    (start) => {
      let y = start
      for (const { row, detail, height } of items) {
        box(40, y, 944, height, PANEL)
        label(row.name, 64, y + 44, 28, INK, 600, 610)
        detail.forEach((s, i) => label(s, 64, y + 80 + 36 * i, 28, MUTED, 400, 610))
        const cy = y + height / 2
        if (typeof row.value === 'boolean') {
          box(849, cy - 24, 94, 48, row.value ? BLUE : GREY, 24)
          box(row.value ? 899 : 853, cy - 20, 40, 40, WHITE, 20)
          add(40, y, 944, height, () => a.send({ type: 'set', key: row.key, value: !row.value }))
        } else {
          p.multi(valueLabel(row, row.value, t), 888, cy, 202, 24, MUTED, 400, 3, 'right')
          glyph('next', 935, cy, 36)
          add(40, y, 944, height, () => a.select(row))
        }
        y += height + 8
      }
    },
  )
}

export function editor(
  p: Painter,
  row: ProtocolParameter,
  digits: string,
  input: (s: string) => void,
  back: () => void,
  save: (v: ParameterValue) => void,
) {
  const { t, button, box, label, mark, add } = p
  p.back(row.name, back, 635)
  if (row.options) {
    const choices = row.options
    p.list(124, 476, choices.length * 96 + 24, (y) =>
      choices.forEach((option, i) => {
        const active = row.value === option.value
        box(40, y + 96 * i, 944, 88, active ? PALE : PANEL)
        label(option.label, 64, y + 96 * i + 44, 28, INK, 600, 816)
        if (active) mark(924, y + 96 * i + 44, true, 40, BLUE)
        add(40, y + 96 * i, 944, 88, () => save(option.value))
      }),
    )
    return
  }
  const min = row.min ?? 0,
    max = row.max ?? Number.MAX_SAFE_INTEGER
  const valid = digits !== '' && Number(digits) >= min && Number(digits) <= max
  button(t('Confirm', '确认'), 800, 32, 184, 60, valid ? () => save(Number(digits)) : undefined)
  p.lines(row.description, 430, 26, 400, 4).forEach((s, i) => label(s, 40, 160 + 34 * i, 26, MUTED, 400, 430))
  box(40, 314, 430, 94, valid ? PALE : YELLOW)
  label(digits || '—', 442, 361, 44, INK, 600, 380, 'right')
  label(t('Range ', '范围  ') + min + ' – ' + max, 40, 454, 26, valid ? MUTED : AMBER, 600, 430)
  ;['1', '2', '3', '4', '5', '6', '7', '8', '9', t('Clear', '清空'), '0', '⌫'].forEach((key, i) => {
    const value =
      i === 9 ? '' : i === 11 ? digits.slice(0, -1) : (digits + key).replace(/^0+(?=\d)/, '').slice(0, 9)
    button(
      key,
      516 + 158 * (i % 3),
      124 + 110 * Math.floor(i / 3),
      150,
      102,
      () => input(value),
      PANEL,
      INK,
      32,
      16,
    )
  })
}

function captions(p: Painter) {
  const { t } = p
  return {
    parameters: t('Parameters', '参数'),
    instruments: t('Instruments', '仪器'),
    modules: t('Deck hardware', '甲板硬件'),
    offsets: t('Labware Offsets', '耗材偏移量'),
    labware: t('Labware & Liquids', '耗材和液体'),
    camera: t('Camera', '相机'),
  }
}

export function preparing(p: Painter, v: ProtocolView, a: SetupNav, step?: SetupTab) {
  const { t, label, box, multi, glyph, button, add, mark } = p
  const names = captions(p)
  const tools = v.rows.filter((r) => r.kind === 'instrument')
  const modules = v.rows.filter((r) => hardware(r) && r.kind !== 'instrument')
  const labware = v.rows.filter((r) => !hardware(r))
  const simulate = v.strategy === 'simulate'
  const inspectLabware = !simulate && labware.some((r) => !r.match)
  if (step) {
    p.back(names[step], () => a.step(), 605)
    if (step === 'parameters') parameterTable(p, v, false, 124)
    else if (step === 'instruments' || step === 'modules' || (step === 'labware' && inspectLabware)) {
      button(t('Check again', '重新检查'), 762, 32, 222, 60, () => a.send({ type: 'check' }))
      const rows = step === 'instruments' ? tools : step === 'labware' ? labware : modules
      table(
        p,
        [t('Location', '位置'), t('Required', '需要'), t('Attached', '当前安装')],
        [202, 344, 366],
        rows.map((r) => [mount(r.slot, t), r.label || '—', (r.match ? '✓ ' : '! ') + (r.actual || '—')]),
        124,
      )
    } else {
      if (step === 'labware') {
        table(
          p,
          [t('Location', '位置'), t('Labware', '耗材')],
          [246, 666],
          labware.filter((r) => r.part).map((r) => [r.slot, r.label]),
          124,
        )
      } else {
        box(40, 124, 944, 434, PANEL)
        glyph(step === 'camera' ? 'camera' : 'deck', 512, 252, 72, MUTED)
        multi(
          step === 'camera'
            ? t('No camera is available in the simulator.', '模拟器未连接相机。')
            : t(
                'The virtual deck uses nominal positions. No physical offsets are measured.',
                '虚拟甲板使用模型标称位置，不测量实物偏移量。',
              ),
          512,
          370,
          790,
          28,
          MUTED,
          400,
          3,
          'center',
        )
      }
      button(t('Confirm', '确认'), 776, 32, 208, 60, () => a.confirm(step))
    }
    return
  }
  label(t('Prepare to run', '准备运行'), 40, 51, 28, INK, 700, 438)
  label(v.title, 40, 90, 28, INK, 400, 456)
  // The simulator's replace/verify controls use the space left by the truncated protocol name.
  if (v.hasTips) button(t('Reset tips', '重置吸头'), 512, 33, 226, 56, () => a.open('tips'))
  else if (!v.ready)
    button(
      simulate ? t('Apply setup', '应用配置') : t('Check again', '重新检查'),
      512,
      33,
      226,
      56,
      simulate ? () => a.open('apply') : () => a.send({ type: 'check' }),
    )
  else if (v.canUndo)
    button(t('Undo setup', '撤销配置'), 512, 33, 226, 56, () => a.send({ type: 'undo' }), PALE, INK)
  const msg =
    v.message ||
    (!v.ready
      ? simulate
        ? t('Review the simulated configuration.', '请核对模拟配置。')
        : t('Check the installed hardware.', '请检查已安装的硬件。')
      : '')
  if (msg) {
    box(40, 116, 704, 42, YELLOW, 10)
    label(msg, 56, 137, 21, AMBER, 600, 624)
    glyph('next', 714, 137, 28, AMBER)
    add(40, 116, 704, 42, () => a.open('notice'))
  }
  p.circle(818, 82, 100, 'stop', () => a.open('exit'))
  p.circle(934, 82, 100, 'play', v.ready && !v.hasTips ? a.start : undefined)
  type Card = { key: SetupTab; ok?: boolean; info: string }
  const cards: Card[] = []
  if (v.params.length)
    cards.push({
      key: 'parameters',
      ok: true,
      info: changed(v) ? t('Custom values', '自定义值') : t('Default values', '默认值'),
    })
  function attached(key: 'instruments' | 'modules', rows: typeof tools) {
    const missing = rows.filter((r) => !r.match).length
    const count = rows.filter((r) => r.part && r.match && r.kind !== 'fixture').length
    const kind = key === 'modules' ? t('module', '模块') : t('instrument', '仪器')
    cards.push({
      key,
      ok: !missing,
      info: missing
        ? t(missing + ' mismatched', missing + ' 项不匹配')
        : t(count + ' ' + kind + (count === 1 ? '' : 's') + ' attached', '已安装 ' + count + ' 个' + kind),
    })
  }
  attached('instruments', tools)
  attached('modules', modules)
  const count = labware.filter((r) => r.part).length
  const mismatches = labware.filter((r) => !r.match).length
  cards.push(
    {
      key: 'offsets',
      ok: a.confirmed.has('offsets'),
      info: a.confirmed.has('offsets')
        ? t('Virtual positions', '模拟位置')
        : t('Offsets not applied', '未应用偏移量'),
    },
    {
      key: 'labware',
      ok: inspectLabware ? false : a.confirmed.has('labware') || undefined,
      info: inspectLabware
        ? t(mismatches + ' mismatched', mismatches + ' 项不匹配')
        : t(count + ' on-deck labware', '甲板上有 ' + count + ' 件耗材'),
    },
    { key: 'camera', ok: a.confirmed.has('camera') || undefined, info: t('Disabled', '已禁用') },
  )
  p.list(172, 428, cards.length * 96 + 32, (start) =>
    cards.forEach((card, i) => {
      const y = start + 96 * i,
        done = card.ok
      box(40, y, 944, 88, done === undefined ? PANEL : done ? GREEN : YELLOW)
      if (done !== undefined) mark(82, y + 44, done, 36, done ? DARK_GREEN : AMBER)
      label(names[card.key], done === undefined ? 64 : 116, y + 44, 28, INK, 600, 443)
      label(card.info, 888, y + 44, 22, MUTED, 400, 320, 'right')
      glyph('next', 936, y + 44, 36)
      add(40, y, 944, 88, () => a.step(card.key))
    }),
  )
}

export function progress(p: Painter, title: string, name: string) {
  p.glyph('update', 512, 202, 86, BLUE)
  p.label(title, 512, 308, 40, INK, 700, 940, 'center')
  p.multi(name, 512, 402, 876, 28, MUTED, 400, 3, 'center')
}
