import { drawDeck } from './protocolDeck.ts'
import type { RunIntervention } from './onboardPort.ts'
import { BLUE, INK, MUTED, PALE, PANEL, WHITE, type Painter } from './protocolPaint.ts'

const SURFACE = '#edeef0'

export function pauseIcon(p: Painter, x: number, y: number, fg: string, bg: string) {
  p.box(x - 16, y - 16, 32, 32, fg, 16)
  for (const dx of [-6, 2]) p.box(x + dx, y - 7, 4, 14, bg, 0)
}

function transferIcon(p: Painter) {
  p.box(64, 78, 32, 32, WHITE, 16)
  p.ctx.save()
  p.ctx.translate(80, 94)
  for (let i = 0; i < 4; i++) {
    p.box(-1, -9, 2, 10, BLUE, 0)
    p.ctx.fillStyle = BLUE
    p.ctx.fill(new Path2D('M-4 -7L0 -12L4 -7Z'))
    p.ctx.rotate(Math.PI / 2)
  }
  p.ctx.restore()
}

function notes(p: Painter, text: string, x: number, y: number, w: number, count: number) {
  const value = text.length > 220 ? text.slice(0, 217) + '...' : text
  p.label(p.t('Notes', '备注'), x, y, 22, INK, 600)
  const rows = value.split(/\r?\n/).flatMap(line => p.lines(line, w, 22, 400, 20))
  p.list(y + 20, count * 28, rows.length * 28, start => {
    rows.forEach((s, i) => p.label(s, x, start + 14 + i * 28, 22, INK, 400, w))
  }, x + w + 8)
}

function move(p: Painter, req: Extract<RunIntervention, { kind: 'move' }>) {
  const { t, box, label } = p
  const slot = (value: string) => value === 'offDeck' ? t('Off deck', '甲板外') : value
  const top = req.message ? 168 : 218
  box(64, top, 410, 164, SURFACE, 8)
  p.multi(req.name.slice(0, 180), 80, top + 44, 378, 22, INK, 600)
  box(80, top + 88, 378, 1, PANEL, 0)
  let x = 80
  for (const [i, value] of [slot(req.from), slot(req.to)].entries()) {
    const w = Math.min(154, Math.max(60, p.width(value, 22) + 24))
    box(x, top + 104, w, 44, WHITE, 4)
    label(value, x + w / 2, top + 126, 22, INK, 600, w - 12, 'center')
    x += w
    if (i === 0) label('→', x + 28, top + 125, 36, INK, 400, 56, 'center')
    x += 56
  }
  if (req.message) notes(p, req.message, 64, 358, 410, 2)
  drawDeck(p, req.deck, 502, 152, 458, 304, {
    handoff: { ...req, still: matchMedia('(prefers-reduced-motion: reduce)').matches },
  })
}

function stacker(p: Painter, req: Extract<RunIntervention, { kind: 'fill' | 'empty' }>) {
  const { t, box, label } = p
  const fill = req.kind === 'fill'
  box(64, 168, 444, 160, SURFACE, 8)
  box(80, 184, 60, 44, WHITE, 4)
  label(req.slot, 110, 206, 22, INK, 600, 48, 'center')
  label(t('Flex Stacker', 'Flex 外置堆栈'), 156, 206, 22, INK, 600, 330)
  box(80, 244, 412, 1, PANEL, 0)
  const quantity = req.count === undefined ? '' : req.count + ' × '
  p.multi(quantity + req.name.slice(0, 180), 80, 286, 412, 22, INK, 400)
  if (req.message) notes(p, req.message, 64, 354, 444, 3)

  // Static, offline illustration. Show direction, not a fabricated inventory.
  box(540, 168, 420, 272, SURFACE, 8)
  p.glyph('stacker', 708, 304, 220, MUTED)
  p.ctx.save()
  p.ctx.translate(844, 304)
  if (!fill) p.ctx.rotate(Math.PI)
  box(-7, -56, 14, 86, BLUE, 2)
  p.ctx.fill(new Path2D('M-32 24H32L0 56Z'))
  p.ctx.restore()
}

/** Draw only the current request. Time and the acknowledgement are both owned by the player. */
export function intervention(
  p: Painter,
  req: RunIntervention,
  elapsed: string,
  resume: () => void,
  cancel: () => void,
) {
  const { t, box, label } = p
  const title = req.kind === 'pause' ? t('Pause', '暂停')
    : req.kind === 'move' ? t('Move Labware', '移动实验耗材')
    : req.kind === 'fill' ? t('Refill Stacker', '补充堆栈') : t('Empty Stacker', '清空堆栈')
  p.dim(() => {}, 32, 44, 960, 512)
  box(32, 44, 960, 100, BLUE, 12)
  box(32, 132, 960, 12, BLUE, 0)
  if (req.kind === 'pause') pauseIcon(p, 80, 94, WHITE, BLUE)
  else transferIcon(p)
  label(title, 112, 94, 28, WHITE, 700, 620)
  // Offline playback must also be escapable without confirming the requested handoff.
  p.button(t('Cancel run', '取消运行'), 780, 64, 180, 60, cancel, '#ffffff26', WHITE)
  if (req.kind === 'pause') {
    box(220, 176, 584, 90, SURFACE, 8)
    label(t('Paused For', '暂停时间'), 244, 221, 28, INK)
    label(elapsed, 780, 221, 28, INK, 600, 280, 'right')
    notes(p, req.message?.trim() || t('Pausing protocol', '暂停协议'), 220, 302, 584, 4)
  } else if (req.kind === 'move') move(p, req)
  else stacker(p, req)
  p.button(t('Confirm and resume', '确认并继续'), 64, 464, 896, 60, resume, PALE, INK)
}
