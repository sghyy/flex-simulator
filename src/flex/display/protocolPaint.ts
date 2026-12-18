import { icon, type Glyph } from './art.ts'
import type {
  ProtocolView,
  ProtocolAction,
  ProtocolParameter,
  ParameterValue,
} from '../runtime/protocolView.ts'

export const INK = '#16212d',
  MUTED = '#4a4c4e',
  GREY = '#737578',
  PANEL = '#cbcccc'
export const GREEN = '#8afbab',
  DARK_GREEN = '#03683e',
  SUCCESS = '#1ca850'
export const YELLOW = '#ffe1a4',
  AMBER = '#825512',
  RED = '#de1b1b',
  LIGHT_RED = '#f8c8c9'
export const PURPLE = '#9e39a8',
  LILAC = '#ecc2f2',
  BLUE = '#006cfa',
  PALE = '#bfdcfd',
  WHITE = '#fff'

type Run = () => void
export type ProtocolHit = { x: number; y: number; w: number; h: number; run: Run; hold?: Run }
export type Dialog =
  | 'menu'
  | 'delete'
  | 'readOnly'
  | 'attach'
  | 'exitQuick'
  | 'instructions'
  | 'offset'
  | 'liquidDetail'
  | 'reset'
  | 'discard'
  | 'exit'
  | 'apply'
  | 'missing'
  | 'attachment'
  | 'door'
  | 'notice'
  | 'stop'
  | 'error'
  | 'tips'
export type Actions = {
  send: (action: ProtocolAction) => void
  open: (dialog?: Dialog) => void
}
type Copy = (en: string, zh: string) => string

// All measurements use display pixels. The hit list and painting share the same viewport.
export function painter(ctx: CanvasRenderingContext2D, zh: boolean, offset: number) {
  const hits: ProtocolHit[] = []
  const t: Copy = (en, cn) => (zh ? cn : en)
  let top = 0,
    bottom = 600,
    limit = 0
  function add(x: number, y: number, w: number, h: number, run?: Run, hold?: Run) {
    const start = Math.max(top, y),
      end = Math.min(bottom, y + h)
    if (run && start < end) hits.push({ x, y: start, w, h: end - start, run, hold })
  }
  function box(x: number, y: number, w: number, h: number, c: string, r = 16) {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fill()
  }
  function font(size: number, bold: number) {
    ctx.font = bold + ' ' + size + 'px "Public Sans","Microsoft YaHei UI","PingFang SC",sans-serif'
  }
  function width(s: string, size = 28, bold = 600) {
    font(size, bold)
    return ctx.measureText(s).width
  }
  function label(
    s: string,
    x: number,
    y: number,
    size = 28,
    c = INK,
    bold = 600,
    w = 1024,
    align: CanvasTextAlign = 'left',
  ) {
    font(size, bold)
    ctx.textBaseline = 'middle'
    ctx.textAlign = align
    ctx.fillStyle = c
    if (ctx.measureText(s).width > w) {
      while (s && ctx.measureText(s + '…').width > w) s = s.slice(0, -1)
      s += '…'
    }
    ctx.fillText(s, x, y)
  }
  function lines(s: string, w: number, size = 22, bold = 400, max = 2) {
    font(size, bold)
    const out: string[] = []
    let rest = s.trim()
    while (out.length < max - 1 && ctx.measureText(rest).width > w) {
      let n = 1
      while (n < rest.length && ctx.measureText(rest.slice(0, n + 1)).width <= w) n++
      const word = rest.lastIndexOf(' ', n)
      if (word > n / 2) n = word
      out.push(rest.slice(0, n).trim())
      rest = rest.slice(n).trim()
    }
    if (rest) out.push(rest)
    return out
  }
  function multi(
    s: string,
    x: number,
    y: number,
    w: number,
    size = 22,
    c = INK,
    bold = 400,
    max = 2,
    align: CanvasTextAlign = 'left',
  ) {
    const rows = lines(s, w, size, bold, max)
    rows.forEach((v, i) => label(v, x, y + (i - (rows.length - 1) / 2) * (size + 6), size, c, bold, w, align))
  }
  function list(y: number, h: number, content: number, draw: (start: number) => void, barX = 1005) {
    top = y
    bottom = y + h
    limit = Math.max(0, content - h)
    const current = Math.min(offset, limit)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, y, 1024, h)
    ctx.clip()
    draw(y - current)
    ctx.restore()
    if (limit > 0) {
      const height = Math.max(28, (h * h) / content)
      box(barX, y + ((h - height) * current) / limit, 6, height, '#16212d40', 4)
    }
    top = 0
    bottom = 600
  }
  function glyph(key: Glyph, x: number, y: number, size = 32, c = INK) {
    if (key !== 'back') return icon(ctx, key, x, y, size, c)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(Math.PI)
    icon(ctx, 'next', 0, 0, size * 1.4, c)
    ctx.restore()
  }
  function button(
    s: string,
    x: number,
    y: number,
    w: number,
    h: number,
    run?: Run,
    c = BLUE,
    fg = WHITE,
    size = 22,
    r = 32,
  ) {
    box(x, y, w, h, run ? c : PANEL, r)
    label(s, x + w / 2, y + h / 2, size, run ? fg : GREY, 600, w - 20, 'center')
    add(x, y, w, h, run)
  }
  function back(title: string, run: Run, w = 700, y = 62) {
    glyph('back', 52, y, 48)
    add(0, y - 48, 96, 96, run)
    label(title, 104, y, 40, INK, 700, w)
  }
  function mark(x: number, y: number, ok: boolean, d = 36, color = ok ? DARK_GREEN : AMBER, fg = WHITE) {
    box(x - d / 2, y - d / 2, d, d, color, d / 2)
    if (ok) glyph('check', x, y, d * 0.65, fg)
    else label('!', x, y, d * 0.76, fg, 700, d, 'center')
  }
  function pin(x: number, y: number, c = INK) {
    box(x - 7, y - 13, 14, 21, c, 2)
    box(x - 5, y - 11, 10, 17, WHITE, 0)
    box(x - 10, y - 13, 20, 2, c, 1)
    box(x - 10, y + 6, 20, 3, c, 1)
    box(x - 1.5, y + 8, 3, 9, c, 1)
  }
  function play(x: number, y: number, d: number, c = WHITE) {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.moveTo(x - d * 0.28, y - d * 0.45)
    ctx.lineTo(x + d * 0.36, y)
    ctx.lineTo(x - d * 0.28, y + d * 0.45)
    ctx.fill()
  }
  function circle(x: number, y: number, d: number, kind: 'stop' | 'play' | 'pause', run?: Run) {
    box(x - d / 2, y - d / 2, d, d, !run ? PANEL : kind === 'stop' ? RED : BLUE, d / 2)
    const c = run ? WHITE : GREY
    if (kind === 'play') play(x, y, d * 0.45, c)
    else if (kind === 'stop') {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(Math.PI / 4)
      box(-d * 0.23, -d * 0.05, d * 0.46, d * 0.1, c, 0)
      box(-d * 0.05, -d * 0.23, d * 0.1, d * 0.46, c, 0)
      ctx.restore()
    } else for (const dx of [-0.16, 0.06]) box(x + d * dx, y - d * 0.2, d * 0.1, d * 0.4, c, 0)
    add(x - d / 2, y - d / 2, d, d, run)
  }
  // A modal owns the complete touch surface. Dismissing it cannot also activate a row behind it.
  function dim(close: Run, x: number, y: number, w: number, h: number) {
    hits.length = 0
    limit = 0
    box(0, 0, 1024, 600, '#16212d66', 0)
    add(0, 0, 1024, y, close)
    add(0, y + h, 1024, 600 - y - h, close)
    add(0, y, x, h, close)
    add(x + w, y, 1024 - x - w, h, close)
    box(x, y, w, h, WHITE, 12)
  }
  function dialog(
    title: string,
    body: string,
    close: Run,
    confirm?: Run,
    action = t('Confirm', '确认'),
    danger = false,
  ) {
    dim(close, 147, 56, 730, 488)
    if (danger) mark(195, 106, false, 32, '#f09d20')
    label(title, danger ? 227 : 179, 106, 28, INK, 700, danger ? 618 : 666)
    box(147, 155, 730, 1, PANEL, 0)
    const paragraphs = body.split('\n').flatMap((text) => lines(text, 666, 26, 400, 12))
    list(
      184,
      234,
      paragraphs.length * 36 + 8,
      (y) => paragraphs.forEach((row, i) => label(row, 179, y + 18 + i * 36, 26, MUTED, 400, 666)),
      855,
    )
    if (confirm) {
      button(t('Go back', '返回'), 179, 452, 329, 60, close, PALE, INK)
      button(action, 516, 452, 329, 60, confirm, danger ? RED : BLUE, WHITE)
    } else button(t('Close', '关闭'), 179, 452, 666, 60, close)
  }
  return {
    ctx,
    hits,
    t,
    add,
    box,
    width,
    label,
    lines,
    multi,
    list,
    glyph,
    button,
    back,
    mark,
    pin,
    play,
    circle,
    dim,
    dialog,
    get limit() {
      return limit
    },
  }
}
export type Painter = ReturnType<typeof painter>

export const changed = (v: ProtocolView) => v.params.some((p) => p.value !== p.default)
export const valueLabel = (p: ProtocolParameter, value: ParameterValue, t: Copy) =>
  typeof value === 'boolean'
    ? value
      ? t('Yes', '是')
      : t('No', '否')
    : (p.options?.find((o) => o.value === value)?.label ?? String(value))
export const two = (n: number) => String(n).padStart(2, '0')
export function stamp(ms: number) {
  const d = new Date(ms)
  return (
    d.getMonth() +
    1 +
    '/' +
    d.getDate() +
    '/' +
    two(d.getFullYear() % 100) +
    ' ' +
    two(d.getHours()) +
    ':' +
    two(d.getMinutes())
  )
}
