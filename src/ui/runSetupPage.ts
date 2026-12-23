import type { RunRequirements } from '../flex/runtime/runSetup.ts'
import { palette } from './consoleTheme.ts'

// Simulator-only preparation view. The runtime owns the requirements and the live comparison.
export type RunSetupView = {
  profiles: readonly { id: string; title: string }[]
  selected: string
  strategy: 'verify' | 'simulate'
  rows: readonly { slot: string; actual: string; required: string; match: boolean }[]
  ready: boolean
  matched?: boolean
  scope?: RunRequirements['scope']
  analysis?: RunRequirements['analysis']
  revision?: number
  busy: boolean
  canUndo: boolean
  confirmRemoval?: boolean
  message: string
}

export type RunSetupControls = {
  read(): RunSetupView
  select(id: string): void
  choose(strategy: RunSetupView['strategy']): void
  apply(): void
  undo(): void
  verify(): void
}

type Painter = {
  box(x: number, y: number, w: number, h: number, fill: string, radius: number, run?: () => void): void
  label(
    value: string,
    x: number,
    y: number,
    size: number,
    color: string,
    weight?: number,
    align?: CanvasTextAlign,
    maxWidth?: number,
  ): void
  clearHits(): void
}

const rowsPerPage = 4
const choicesPerPage = 5

// A touch may arrive after another input has changed hardware, strategy or target.
function comparison(view: RunSetupView) {
  return JSON.stringify([
    view.revision,
    view.selected,
    view.strategy,
    view.scope,
    view.analysis,
    view.rows,
    view.matched,
    view.ready,
    !!view.confirmRemoval,
  ])
}

export function createRunSetupPage({ box, label, clearHits }: Painter) {
  let page = 0
  let choices: number | undefined
  let confirmation: string | undefined
  let previous = ''

  function close() {
    choices = undefined
    confirmation = undefined
  }

  function paint(controls: RunSetupControls, zh: boolean, dark = false) {
    const { ink, muted, accent, contrast, tile, surface, warning, outline } = palette(dark)
    const matchFill = dark ? '#15494d' : '#d6f3ec'
    const diffFill = dark ? '#42332c' : '#fff1df'
    const view = controls.read()
    const { profiles, rows, ready, busy, strategy, selected } = view
    const current = profiles.findIndex((item) => item.id === selected)
    const profile = profiles[current]
    const verify = strategy === 'verify'
    const dependencies = view.scope === 'dependencies'
    const awaitingAnalysis = view.analysis === 'pending' || view.analysis === 'failed'
    const key = comparison(view)
    if (key !== previous) page = 0
    previous = key
    if (busy || (confirmation && (!profile || key !== confirmation))) close()

    function button(x: number, y: number, w: number, text: string, run?: () => void, primary = false) {
      const active = run && !busy
      box(x, y, w, 64, active && primary ? accent : tile, 13, active ? run : undefined)
      label(text, x + w / 2, y + 32, 22, !active ? muted : primary ? contrast : ink, 600, 'center', w - 24)
    }

    function pager(x: number, y: number, index: number, count: number, change: (next: number) => void) {
      if (count < 2) return
      button(x, y, 72, '‹', index > 0 ? () => change(index - 1) : undefined)
      label(`${index + 1} / ${count}`, x + 124, y + 32, 23, muted, 600, 'center', 100)
      button(x + 176, y, 72, '›', index + 1 < count ? () => change(index + 1) : undefined)
    }

    box(
      40,
      124,
      514,
      64,
      tile,
      12,
      !busy && profiles.length
        ? () => {
            choices = Math.floor(Math.max(0, current) / choicesPerPage)
          }
        : undefined,
    )
    label(profile?.title ?? (zh ? '选择硬件配置' : 'Select hardware'), 60, 156, 23, ink, 600, 'left', 430)
    if (profiles.length) label('▾', 520, 156, 32, muted, 600, 'center')
    box(568, 124, 416, 64, tile, 13)
    for (const mode of ['verify', 'simulate'] as const) {
      const x = mode === 'verify' ? 568 : 776
      const active = mode === strategy
      const title = mode === 'verify' ? (zh ? '仅核对' : 'Check only') : zh ? '替换配置' : 'Replace'
      box(x, 124, 208, 64, active ? accent : tile, 13, active || busy ? undefined : () => controls.choose(mode))
      label(title, x + 104, 156, 22, active ? contrast : muted, 600, 'center')
    }

    const count = rows.filter((row) => !row.match).length
    const title = dependencies ? (zh ? '运行依赖' : 'Required hardware') : zh ? '完整配置' : 'Full layout'
    label(title, 40, 216, 21, muted, 600)
    if (count) {
      const summary = zh ? `${count} 处差异` : `${count} ${count === 1 ? 'difference' : 'differences'}`
      label(summary, 979, 216, 23, warning, 600, 'right')
    }

    box(40, 240, 944, 38, tile, 8)
    label(zh ? '位置' : 'Position', 56, 259, 21, muted)
    label(zh ? '当前配置' : 'Installed', 234, 259, 21, muted)
    label(zh ? '目标要求' : 'Required', 590, 259, 21, muted)
    const pages = Math.ceil(rows.length / rowsPerPage)
    const start = page * rowsPerPage
    rows.slice(start, start + rowsPerPage).forEach((row, i) => {
      const y = 303 + 46 * i
      if (row.match && i) box(56, y - 23, 908, 1, outline, 0)
      if (!row.match) box(40, y - 22, 944, 44, diffFill, 6)
      label(row.slot, 56, y, 21, ink, 600, 'left', 166)
      label(row.actual, 234, y, 21, muted, 400, 'left', 340)
      label(row.required, 590, y, 21, ink, 600, 'left', 330)
      const color = row.match ? accent : warning
      box(934, y - 14, 28, 28, row.match ? matchFill : dark ? '#69452a' : '#ffe1a6', 14)
      label(row.match ? '✓' : '!', 948, y, 20, color, 700, 'center')
    })
    if (!rows.length) {
      let text = zh ? '没有待核对的硬件' : 'No hardware to check'
      if (view.analysis === 'pending') text = zh ? '分析中' : 'Analyzing'
      if (view.analysis === 'failed') text = zh ? '分析失败' : 'Analysis failed'
      label(text, 512, 366, 26, muted, 500, 'center')
    }
    const hint = dependencies
      ? zh
        ? '仅核对运行所需硬件，其余无冲突的设备将保留。'
        : 'Only required hardware is checked. Compatible extras stay installed.'
      : verify
        ? zh
          ? '仅校验当前配置。如需调整，请前往「硬件」或「甲板配置」。'
          : 'Check only. Make changes in Instruments or Deck configuration.'
        : zh
          ? '按表中要求替换硬件，替换后可撤销。'
          : 'Replace hardware to match the table. You can undo this change.'
    label(view.message || (ready || busy || !profile ? '' : hint), 40, 492, 22, muted, 500, 'left', 944)
    pager(40, 522, page, pages, (next) => {
      page = next
    })
    if (!verify && view.canUndo) {
      button(472, 522, 212, zh ? '撤销替换' : 'Undo', () => {
        const latest = controls.read()
        if (!latest.busy && latest.canUndo && comparison(latest) === key) controls.undo()
      })
    }

    function submit() {
      const latest = controls.read()
      const confirmed = confirmation === key
      close()
      if (
        latest.busy ||
        latest.ready ||
        !latest.profiles.some((item) => item.id === selected) ||
        comparison(latest) !== key
      )
        return
      if (verify) controls.verify()
      else if (latest.confirmRemoval && !confirmed) confirmation = key
      else controls.apply()
    }

    if (ready && !busy) {
      box(700, 522, 284, 64, matchFill, 13)
      label(zh ? '准备就绪' : 'Ready', 842, 554, 26, accent, 600, 'center')
    } else {
      const action = view.matched
        ? zh
          ? '确认准备'
          : 'Confirm setup'
        : verify
          ? zh
            ? '校验配置'
            : 'Check setup'
          : zh
            ? '一键替换'
            : 'Replace hardware'
      button(
        700,
        522,
        284,
        busy ? (zh ? '处理中…' : 'Updating…') : action,
        profile && !awaitingAnalysis && (rows.length || view.matched) ? submit : undefined,
        true,
      )
    }

    if (choices === undefined && !confirmation) return
    clearHits()
    box(0, 0, 1024, 600, 'rgba(11,19,34,.45)', 0)
    if (choices !== undefined) {
      const total = Math.max(1, Math.ceil(profiles.length / choicesPerPage))
      choices = Math.min(choices, total - 1)
      const first = choices * choicesPerPage
      box(126, 76, 772, total > 1 ? 504 : 452, surface, 18)
      label(zh ? '选择目标配置' : 'Select a hardware setup', 158, 132, 32, ink, 700)
      button(724, 100, 144, zh ? '取消' : 'Cancel', close)
      profiles.slice(first, first + choicesPerPage).forEach(({ id, title }, i) => {
        // The first row starts below the selector. A second tap cannot pick a different profile.
        const y = 190 + i * 64
        const active = selected === id
        box(154, y, 716, 60, active ? matchFill : tile, 10, () => {
          close()
          const latest = controls.read()
          if (!active && !latest.busy && latest.profiles.some((item) => item.id === id)) controls.select(id)
        })
        label(title, 176, y + 30, 25, ink, 600, 'left', 620)
        if (active) label('✓', 834, y + 30, 26, ink, 600, 'center')
      })
      pager(388, 510, choices, total, (next) => {
        choices = next
      })
    } else {
      box(152, 152, 720, 296, surface, 18)
      label(
        zh ? '替换硬件并移除耗材？' : 'Replace hardware and remove labware?',
        192,
        204,
        29,
        ink,
        700,
        'left',
        640,
      )
      label(profile.title, 192, 262, 26, ink, 600, 'left', 640)
      label(
        zh ? '此次替换会移除受影响位置的耗材。' : 'Labware at affected positions will be removed.',
        192,
        303,
        24,
        muted,
        400,
        'left',
        640,
      )
      button(192, 358, 312, zh ? '取消' : 'Cancel', close)
      button(520, 358, 312, zh ? '确认替换' : 'Replace', submit, true)
    }
  }

  return { paint, close, get modal() { return choices !== undefined || !!confirmation } }
}
