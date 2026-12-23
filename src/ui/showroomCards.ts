import { palette } from './consoleTheme'
import { partCaption, partName } from './sceneText'
import { showroomPreviews } from './showroomThumbnails'
import type { benchPanel } from './benchPanel'

type Paint = Pick<Parameters<typeof benchPanel>[0], 'ctx' | 'add' | 'box' | 'text'>

// Keep the entire product name on the hit region. Only the painted caption
// wraps, balancing the two lines without splitting volume units.
function captionRows(ctx: CanvasRenderingContext2D, name: string, width: number) {
  if (ctx.measureText(name).width <= width * 1.1) return [name]
  const words = name.split(' ')
  let rows = [name]
  let best = Infinity
  for (let i = 1; i < words.length; ++i) {
    const a = words.slice(0, i).join(' ')
    const b = words.slice(i).join(' ')
    if (a.endsWith('·') || b === 'µL' || b === 'mL') continue
    const score = Math.max(ctx.measureText(a).width, ctx.measureText(b).width)
    if (score < best) {
      best = score
      rows = [a, b.replace(/^· /, '')]
    }
  }
  return rows
}

export function showroomCards(
  { ctx, add, box, text }: Paint,
  thumbnail: (part: string) => Promise<HTMLCanvasElement>,
  redraw: () => void,
  stage: (part: string) => void,
) {
  const previews = showroomPreviews(thumbnail, redraw)
  return function cards(
    items: string[],
    x: number,
    y: number,
    height: number,
    installed: string | undefined,
    pending: string | null | undefined,
    dark: boolean,
  ) {
    const theme = palette(dark)
    const images = previews(items)
    if (!items.length) return
    const cols = items.length === 4 ? 2 : Math.min(3, items.length)
    const rows = items.length > 3 ? 2 : 1
    const w = 366 / cols - 6
    const h = (height + 6) / rows - 6
    let focused: string | undefined
    items.forEach((part, i) => {
      // Keep each pipette family in the same column across volume variants.
      const cell = items.length === 6 && items[0] === 'single50' ? Math.floor(i / 2) + (i % 2) * cols : i
      const left = x + (cell % cols) * (w + 6)
      const top = y + Math.floor(cell / cols) * (h + 6)
      const hot = add(partName(part), left, top, w, h, () => stage(part))
      if (hot) focused = part
      const fitted = part === installed
      const selected = pending === undefined ? fitted : part === pending
      const removing = pending === null && fitted
      const accent = removing ? theme.warning : theme.accent
      box(
        left,
        top,
        w,
        h,
        10,
        removing ? (dark ? '#523a2f' : '#fff1ec') : selected ? (dark ? '#16484e' : '#daf3ed')
          : hot ? theme.hot : dark ? theme.tile : '#ffffff',
        hot || selected || removing ? accent : theme.outline,
      )

      const side = cols === 2 && rows === 2
      const labelWidth = side ? w - 86 : w - 12
      ctx.font = '600 12px "Segoe UI","Microsoft YaHei",system-ui,sans-serif'
      const lines = captionRows(ctx, partCaption(part), labelWidth)
      const labelY = top + (side ? h / 2 : h - 12 - (lines.length - 1) * 7)
      const labelX = left + (side ? 80 + labelWidth / 2 : w / 2)
      const frameHeight = side ? h - 8 : h - 12 - lines.length * 14
      const imageWidth = Math.min(side ? 76 : w - 10, (frameHeight * 4) / 3)
      const cx = left + (side ? 40 : w / 2)
      const cy = top + 4 + frameHeight / 2
      const image = images.get(part)
      if (image) {
        ctx.drawImage(image, cx - imageWidth / 2, cy - imageWidth * 0.375, imageWidth, imageWidth * 0.75)
      } else {
        text(image === null ? '—' : '···', cx, cy, 16, '#879ba6', 600)
      }
      lines.forEach((line, n) =>
        text(
          line,
          labelX,
          labelY + (n - (lines.length - 1) / 2) * 14,
          12,
          selected || removing ? accent : theme.ink,
          600,
          'center',
          labelWidth,
        ),
      )
      if (selected || fitted) {
        const gx = side ? left + 13 : left + w - 13
        const gy = top + 13
        box(gx - 8, gy - 8, 16, 16, 8, selected || removing ? accent : '#657b88')
        text(removing ? '−' : fitted ? '✓' : '+', gx, gy, 12, selected || removing ? theme.contrast : '#ffffff', 700)
      }
    })
    return focused
  }
}
