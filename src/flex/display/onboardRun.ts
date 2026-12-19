import type { OnboardRun } from './onboardPort.ts'
import { intervention, pauseIcon } from './onboardIntervention.ts'
import {
  type Painter, AMBER, BLUE, GREY, INK, LIGHT_RED, MUTED, PALE, PANEL,
  RED, SUCCESS, WHITE, YELLOW, two,
} from './protocolPaint.ts'

export function clock(ms: number) {
  const s = Math.floor(ms / 1000)
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(two).join(':')
}

type RunNav = {
  slide(i: number): void
  stop(): void
  toggle(): void
}

export function running(p: Painter, v: OnboardRun, a: RunNav, page: number) {
  const { t, label, box, multi, add, glyph } = p
  const active = v.status === 'running'
  const waiting = v.status === 'waiting'
  const status = active ? t('Running', '运行中')
    : waiting ? t('Waiting for user', '等待用户操作') : t('Paused', '已暂停')
  const action = (step: number) => {
    const row = v.actionAt(step)
    const delay = step === v.step ? v.delay ?? row?.delay : row?.delay
    const pause = row?.kind === 'waitForResume' || row?.kind === 'pause'
    // The recording defines the duration. There is no local countdown, skip or acknowledgement.
    const text = delay
      ? t('Pausing for ' + delay.seconds + ' seconds. ', '暂停' + delay.seconds + 's。') + (delay.message ?? '')
      : pause ? row.message?.trim() || t('Pausing protocol', '暂停协议')
      : row ? t(row.en, row.label) : '—'
    return { text: text.trim().slice(0, 300), pause: !!delay || pause }
  }
  const compact = page !== 0
  box(0, 0, 1024, 12, PANEL, 0)
  if (v.total) box(0, 0, 1024 * Math.min(1, v.step / v.total), 12, BLUE, 0)
  label(status, 40, 57, 28, INK, 700)
  p.lines(v.title.slice(0, 180), 670, 28, 600).forEach((s, i) => label(s, 40, 95 + 36 * i, 28, MUTED, 600, 670))
  if (!compact) {
    label(clock(v.elapsedMs), 984, 62, 32, INK, 700, 256, 'right')
    label(t('Step ', '步骤 ') + v.step + ' / ' + v.total, 984, 108, 28, MUTED, 600, 256, 'right')
  }
  p.circle(compact ? 818 : 400, compact ? 82 : 276, compact ? 100 : 200, 'stop', a.stop)
  p.circle(compact ? 934 : 624, compact ? 82 : 276, compact ? 100 : 200, active ? 'pause' : 'play', a.toggle)
  if (!compact) {
    const hint = waiting && !v.intervention
    const text = action(v.step).text + (hint ? t(' · Tap play to continue', ' · 点按继续') : '')
    const h = p.lines(text, 896, 22).length * 28 + 24
    const w = Math.min(944, p.width(text, 22, 400) + 48)
    box(512 - w / 2, 458 - h / 2, w, h, hint ? YELLOW : PALE, 8)
    multi(text, 512, 458, w - 48, 22, hint ? AMBER : INK, 400, 2, 'center')
  } else if (page === 1) {
    // Only ask for the visible window, including in recordings with thousands of commands.
    const pitch = 80
    const count = v.total - v.step + 1
    p.list(176, 324, count * pitch - 8, (start) => {
      for (let i = Math.floor((176 - start) / pitch); i < count; i++) {
        const y = start + i * pitch
        if (y >= 500) break
        label(String(v.step + i), 98, y + 36, 21, MUTED, 400, 76, 'right')
        const row = action(v.step + i)
        const bg = i === 0 ? PALE : '#edeef0'
        box(112, y, 872, 72, bg, 8)
        const inset = row.pause ? 48 : 0
        if (row.pause) pauseIcon(p, 152, y + 36, INK, bg)
        multi(row.text, 136 + inset, y + 36, 824 - inset, 22, INK, 400)
      }
    })
  } else {
    glyph('camera', 512, 271, 76, GREY)
    label(t('No images', '暂无图像'), 512, 363, 32, MUTED, 600, 900, 'center')
  }
  for (let i = 0; i < 3; i++) {
    const x = 464 + i * 48
    const d = i === page ? 16 : 8
    box(x - d / 2, 536 - d / 2, d, d, i === page ? GREY : '#a2aab3', 8)
    add(x - 24, 512, 48, 56, () => a.slide(i))
  }
  if (waiting && v.intervention) {
    intervention(p, v.intervention, clock(v.intervention.waitedMs), a.toggle, a.stop)
  }
}

// A canceled run retains only these scalar fields. It must not hold onto the timeline.
export type RunResult = Pick<OnboardRun, 'id' | 'title' | 'elapsedMs' | 'step' | 'total' | 'issue'> & {
  status: OnboardRun['status'] | 'canceled'
}

type SummaryNav = {
  done(): void
  dashboard(): void
  again(): void
  error(): void
}

export function result(p: Painter, v: RunResult, a: SummaryNav, summary: boolean) {
  const { t, label, box, add, mark } = p
  const success = v.status === 'completed'
  const failed = v.status === 'failed'
  const status = success ? t('Run completed', '运行完成')
    : failed ? t('Run failed', '运行失败') : t('Run canceled', '运行已取消')
  const color = success ? SUCCESS : RED
  const title = v.title.slice(0, 180)
  if (!summary) {
    box(0, 0, 1024, 600, color, 0)
    box(40, 40, 944, 520, '#ffffff32', 12)
    box(48, 48, 928, 504, color, 8)
    const x = 512 - (p.width(status, 80, 700) + 104) / 2
    mark(x + 36, 260, success, 72, WHITE, color)
    label(status, x + 104, 260, 80, WHITE, 700)
    p.multi(title, 512, 368, 784, 32, WHITE, 700, 2, 'center')
    add(0, 0, 1024, 600, a.done)
    return
  }
  mark(56, 50, success, 32, failed || success ? color : '#f09d20')
  label(status, 84, 50, 28, INK, 700)
  label(title, 40, 101, 28, MUTED, 600, 944)
  const fields = [
    t('Duration  ', '用时  ') + clock(v.elapsedMs),
    t('Step  ', '步骤  ') + v.step + ' / ' + v.total,
  ]
  let x = 40
  for (const text of fields) {
    const w = p.width(text, 22, 400) + 24
    box(x, 132, w, 44, PANEL, 4)
    label(text, x + 12, 154, 22, MUTED, 400)
    x += w + 8
  }
  if (failed && v.issue) p.multi(v.issue.slice(0, 200), 40, 242, 944, 24, '#970000', 400, 3)
  const cards = [
    { title: t('Return to dashboard', '返回首页'), bg: PALE, fg: INK, go: a.dashboard },
    { title: t('Run again', '再次运行'), bg: BLUE, fg: WHITE, go: a.again },
  ]
  if (failed) cards.push({ title: t('View error details', '查看错误详情'), bg: LIGHT_RED, fg: '#970000', go: a.error })
  const w = 960 / cards.length - 16
  cards.forEach(({ title, bg, fg, go }, i) => {
    const left = 40 + i * (w + 16)
    box(left, 330, w, 230, bg)
    p.lines(title, w - 48, 32, 600).forEach((s, j) => label(s, left + 24, 378 + j * 42, 32, fg, 600, w - 48))
    if (i === 0) label('←', left + 32, 488, 62, BLUE, 400)
    if (i === 1) p.play(left + 54, 494, 50)
    if (i === 2) mark(left + 56, 492, false, 50, fg)
    add(left, 330, w, 230, go)
  })
}
