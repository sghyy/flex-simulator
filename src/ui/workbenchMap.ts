import { layouts, type Area, type Room } from '../bench/layout.ts'
import { project } from '../bench/stock.ts'
import { t } from '../i18n.ts'
import { benchOrigin, worktopGeometry } from '../world/worktop.ts'
import type { Menu } from './hud'
import type { Controls } from './settingsPanel'

// The tabletop's source shape is in metres, (X, -Z). Read its planar outline
// once per room. The drawing uses the same millimetres as the bench layout.
function outline(room: Room) {
  const geometry = worktopGeometry(room === 'show')
  const { shapes, curveSegments } = geometry.parameters
  const points = (Array.isArray(shapes) ? shapes[0] : shapes).getPoints(curveSegments)
  geometry.dispose()
  const xs = points.map((p) => p.x * 1000)
  const zs = points.map((p) => -p.y * 1000)
  const left = Math.min(...xs)
  const rear = Math.min(...zs)
  const w = Math.max(...xs) - left
  const h = Math.max(...zs) - rear
  return { xs, zs, left, rear, w, h }
}
const tops: Partial<Record<Room, ReturnType<typeof outline>>> = {}

// Rounded closed Flex envelope in world mm. Show a labelled rectangle only,
// excluding the moving door and all optional extensions.
const flex = { x: 232 - benchOrigin.x * 1000, z: -257 - benchOrigin.z * 1000, w: 873, h: 712 }

export function drawWorkbenchMap(
  ui: Controls,
  y: number,
  { environment: room, stock }: Pick<Menu, 'environment' | 'stock'>,
  openBench: () => void,
) {
  const { ctx, box, text, add, left, right, w, dark, fg, muted, accent, fill, line } = ui
  const show = room === 'show'
  const { parts, handoff, wide, power, cables, hub, clearance, expansion, spots } = layouts[room]
  const { placed, hidden } = project(stock, room)
  const top = (tops[room] ??= outline(room))
  const scale = Math.min((w - 24) / top.w, 172 / top.h)
  const mid = left + w / 2
  const panelHeight = show ? 212 : 161
  const cx = mid - (top.left + top.w / 2) * scale
  const cy = y + 146 + (panelHeight - 17) / 2 - (top.rear + top.h / 2) * scale
  const surface = dark ? '#172938' : '#ffffff'
  const dim = Math.round(top.w) + ' × ' + Math.round(top.h) + ' mm'
  text(t('台面分区', 'Workbench map'), left, y + 122, 15, fg, 650, 'left')
  const titleRoom = show ? t('展厅', 'Showroom') : t('实验室', 'Lab')
  text(titleRoom + '  ·  ' + dim, right, y + 122, 12, muted, 500, 'right', w - 138)
  box(left, y + 146, w, panelHeight, 14, fill)
  ctx.save()
  ctx.beginPath()
  top.xs.forEach((x, i) => ctx.lineTo(cx + x * scale, cy + top.zs[i] * scale))
  ctx.closePath()
  ctx.fillStyle = surface
  ctx.fill()
  ctx.strokeStyle = dark ? '#526d81' : '#bdced5'
  ctx.lineWidth = 1
  ctx.stroke()

  const palette = dark
    ? ['#81e4c7', '#cebbff', '#f6ca85', '#f6ca85', '#ffab96', '#9cc5fd']
    : ['#047363', '#6949a7', '#8a570b', '#8a570b', '#ac442d', '#345f99']
  function rect(area: Area, color: string, border: string, dashed = false) {
    const x = cx + area.x * scale
    const z = cy + area.z * scale
    const width = area.w * scale
    const height = area.h * scale
    if (dashed) ctx.setLineDash([3, 2])
    box(x - width / 2, z - height / 2, width, height, Math.min(4, height / 4), color, border)
    if (dashed) ctx.setLineDash([])
    return { x, z, width, height }
  }
  const zoneLabels: string[] = []
  function zone(area: Area, label: string) {
    const color = palette[zoneLabels.length]
    zoneLabels.push(label)
    const { x, z, width, height } = rect(area, color + '1c', color + 'aa')
    let labelX = x
    let labelY = z
    if (area === parts || area === handoff) labelY = z - height / 2 + 11
    if (area === cables && power) labelX = (x - width / 2 + cx + (hub.x - hub.w / 2) * scale) / 2
    if (area === clearance) {
      // Leave the number clear and hatch the two ends of the keep-out strip.
      ctx.strokeStyle = color + '99'
      ctx.beginPath()
      for (let dy = 10; dy + 5 < height / 2 - 2; dy += 5) {
        for (const sign of [-1, 1]) {
          ctx.moveTo(x - width / 2 + 2, z + sign * (dy + 2.5) + 2.5)
          ctx.lineTo(x + width / 2 - 2, z + sign * (dy + 2.5) - 2.5)
        }
      }
      ctx.stroke()
    }
    text(String(zoneLabels.length), labelX, labelY, 13, color, 700)
  }
  zone(parts, t('常用部件', 'Frequent parts'))
  zone(handoff, t('人工交接', 'Hand-off'))
  zone(power ?? cables, t('模块电源', 'Module power'))
  if (power) {
    zone(cables, t('后部走线与集线器', 'Cables and hub'))
    rect(hub, palette[3] + '24', palette[3], true)
  } else zone(hub, t('集线器', 'Stacker hub'))
  zone(clearance, t('塔门留空', 'Door clearance'))
  if (expansion) zone(expansion, t('外设区', 'Peripherals'))
  if (wide) rect(wide, 'transparent', palette[0], true)
  for (const spot of spots) {
    const color = palette[spot.kind === 'parts' ? 0 : 1]
    rect(spot, placed.some((p) => p.spot.id === spot.id) ? color : surface, color)
  }
  const host = rect(flex, fill, muted + 'aa')
  text('Flex', host.x, host.z, show ? 16 : 14, fg, 650)
  ctx.restore()
  const front = y + 146 + panelHeight - 14
  box(mid - 53, front, 22, 1, 0, muted + '88')
  box(mid + 31, front, 22, 1, 0, muted + '88')
  text(t('台前', 'Front'), mid, front, 12, muted, 600)

  const start = y + 146 + panelHeight + 23
  zoneLabels.forEach((label, i) => {
    const x = left + (i % 2) * (w / 2 + 6)
    const row = start + Math.floor(i / 2) * 30
    box(x, row - 10, 21, 20, 5, palette[i] + '1c')
    text(String(i + 1), x + 10.5, row, 12.5, palette[i], 700)
    text(label, x + 29, row, 13, fg, 550, 'left', w / 2 - 35)
  })
  if (wide) {
    ctx.save()
    ctx.setLineDash([3, 2])
    box(left + 1, start + 85, 19, 10, 2, 'transparent', palette[0])
    ctx.restore()
    text(t('宽件预留', 'Wide parts reserve'), left + 29, start + 90, 12.5, muted, 500, 'left')
  }
  const keyX = left + w / 2 + 6
  const keyY = start + (wide ? 90 : 60)
  box(keyX + 1, keyY - 4.5, 12, 9, 2, palette[0])
  box(keyX + 17, keyY - 4.5, 12, 9, 2, palette[1])
  text(t('实心表示已占用', 'Filled = occupied'), keyX + 37, keyY, 12.5, muted, 500, 'left')
  box(left, y + 457, w, 1, 0, line)
  text(t('已占用 ', 'Occupied ') + placed.length + ' / ' + spots.length, left, y + 479, 13, fg, 600, 'left')
  text(t('未展示 ', 'Not on display ') + hidden.length, right, y + 479, 12.5, muted, 500, 'right')
  text(t('按 I 查看清单', 'Press I for inventory'), left, y + 524, 12.5, muted, 500, 'left')
  const title = t('查看三维台面', 'View 3D workbench')
  const hot = add(title, right - 164, y + 505, 164, 38, openBench)
  box(right - 164, y + 505, 164, 38, 10, hot ? ui.hotFill : fill)
  text(title, right - 82, y + 524, 13, hot ? accent : fg, 600)
}
