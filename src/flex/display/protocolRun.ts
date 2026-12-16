import type { ProtocolView } from '../runtime/protocolView.ts'
import {
  type Painter,
  type Actions,
  AMBER,
  BLUE,
  GREY,
  INK,
  LIGHT_RED,
  MUTED,
  PALE,
  PANEL,
  RED,
  SUCCESS,
  WHITE,
  YELLOW,
  stamp,
  two,
} from './protocolPaint.ts'

function clock(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(two).join(':')
}
function localTime(ms: number) {
  const date = new Date(ms)
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join(':')
}
type RunNav = Actions & {
  slide: (i: number) => void
  done: () => void
  again: () => void
  dashboard: () => void
}

export function running(p: Painter, v: ProtocolView, a: RunNav, page: number) {
  const { t, label, box, multi, add, glyph } = p
  const active = v.phase === 'running',
    waiting = v.phase === 'waiting'
  const index = Math.max(0, Math.min(v.index, v.steps.length - 1))
  const status = active
    ? t('Running', '运行中')
    : waiting
      ? t('Waiting for user', '等待用户操作')
      : t('Paused', '已暂停')
  const current = v.steps[index]?.label ?? '—'
  const compact = page !== 0
  box(0, 0, 1024, 12, PANEL, 0)
  if (v.steps.length) box(0, 0, (1024 * (index + 1)) / v.steps.length, 12, BLUE, 0)
  label(status, 40, 57, 28, INK, 700)
  p.lines(v.title, 670, 28, 600).forEach((s, i) => label(s, 40, 95 + 36 * i, 28, MUTED, 600, 670))
  if (!compact) {
    label(clock(v.elapsedMs), 984, 62, 32, INK, 700, 256, 'right')
    if (v.steps.length)
      label(
        t('Step ', '步骤 ') + (index + 1) + ' / ' + v.steps.length,
        984,
        108,
        28,
        MUTED,
        600,
        256,
        'right',
      )
  }
  // Stop requests a pause first. Dismissing the confirmation must not send Resume.
  p.circle(compact ? 818 : 400, compact ? 82 : 276, compact ? 100 : 200, 'stop', () => {
    a.open('stop')
    if (active) a.send({ type: 'pause' })
  })
  p.circle(compact ? 934 : 624, compact ? 82 : 276, compact ? 100 : 200, active ? 'pause' : 'play', () => {
    if (!active && v.doorOpen) a.open('door')
    else a.send({ type: active ? 'pause' : 'resume' })
  })
  if (!compact) {
    const text = v.message || current
    const warning = waiting || !!v.message
    const h = p.lines(text, 892, 22, 400, 3).length * 28 + 24
    const w = Math.min(944, p.width(text, 22, 400) + 48)
    box(512 - w / 2, 458 - h / 2, w, h, warning ? YELLOW : PALE, 8)
    multi(text, 512, 458, w - 48, 22, warning ? AMBER : INK, 400, 3, 'center')
    if (warning) add(40, 458 - h / 2, 944, h, () => a.open('notice'))
  } else if (page === 1) {
    // Index is resolved by the session against the analysis command key, not the translated text.
    const remaining = v.steps.slice(index)
    const items = remaining.map((row, i) => {
      const text = i === 0 && waiting && v.message ? v.message : row.label
      return { text, h: p.width(text, 22, 400) > 846 ? 80 : 52 }
    })
    p.list(
      176,
      324,
      items.reduce((n, e) => n + e.h + 8, 0),
      (start) => {
        let y = start
        for (const [i, item] of items.entries()) {
          if (y > 500) break
          if (y + item.h > 176) {
            label(String(index + i + 1), 78, y + item.h / 2, 22, MUTED, 400, 40, 'right')
            box(90, y, 894, item.h, i === 0 ? (waiting ? YELLOW : PALE) : PANEL, 8)
            multi(item.text, 114, y + item.h / 2, 846, 22, INK, 400)
          }
          y += item.h + 8
        }
      },
    )
  } else {
    glyph('camera', 512, 271, 76, GREY)
    label(t('No images', '暂无图像'), 512, 363, 32, MUTED, 600, 900, 'center')
  }
  for (let i = 0; i < 3; i++) {
    const x = 464 + i * 48,
      d = i === page ? 16 : 8
    box(x - d / 2, 536 - d / 2, d, d, i === page ? GREY : '#a2aab3', 8)
    add(x - 24, 512, 48, 56, () => a.slide(i))
  }
}

export function result(p: Painter, v: ProtocolView, a: RunNav, summary: boolean) {
  const { t, label, box, add, mark } = p
  const success = v.phase === 'completed',
    failed = v.phase === 'failed'
  const status = success
    ? t('Run completed', '运行完成')
    : failed
      ? t('Run failed', '运行失败')
      : t('Run canceled', '运行已取消')
  const color = success ? SUCCESS : RED
  const record = v.history.find((h) => h.runId === v.runId)
  if (!summary) {
    box(0, 0, 1024, 600, color, 0)
    box(40, 40, 944, 520, '#ffffff32', 12)
    box(48, 48, 928, 504, color, 8)
    const x = 512 - (p.width(status, 80, 700) + 104) / 2
    mark(x + 36, 260, success, 72, WHITE, color)
    label(status, x + 104, 260, 80, WHITE, 700)
    p.multi(v.title, 512, 368, 784, 32, WHITE, 700, 2, 'center')
    add(0, 0, 1024, 600, a.done)
    return
  }
  mark(56, 50, success, 32, failed || success ? color : '#f09d20')
  label(status, 84, 50, 28, INK, 700)
  label(record?.title ?? v.title, 40, 101, 28, MUTED, 600, 944)
  const fields = [
    t('Run: ', '运行：') + (record ? stamp(record.startedAt) : '—'),
    t('Simulated: ', '模拟用时：') + clock(record?.elapsedMs ?? v.elapsedMs),
    t('Start: ', '开始：') + (record ? localTime(record.startedAt) : '—'),
    t('End: ', '结束：') + (record ? localTime(record.endedAt) : '—'),
  ]
  let x = 40
  for (const text of fields) {
    const w = p.width(text, 22, 400) + 24
    box(x, 132, w, 44, PANEL, 4)
    label(text, x + 12, 154, 22, MUTED, 400)
    x += w + 8
  }
  if (record)
    label(
      t('Steps completed  ', '已完成步骤  ') + record.completed + ' / ' + record.total,
      40,
      213,
      22,
      MUTED,
      400,
    )
  if (v.hasTips) p.button(t('Reset tips', '重置吸头'), 734, 202, 250, 62, () => a.open('tips'), PALE, INK)
  if (v.message) label(v.message, 40, 272, 22, failed ? '#970000' : MUTED, 400, 666)
  const cards = [
    { title: t('Return to dashboard', '返回首页'), bg: PALE, fg: INK, go: a.dashboard },
    { title: t('Run again', '再次运行'), bg: BLUE, fg: WHITE, go: a.again },
  ]
  if (failed)
    cards.push({
      title: t('View error details', '查看错误详情'),
      bg: LIGHT_RED,
      fg: '#970000',
      go: () => a.open('error'),
    })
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
