import {
  CanvasTexture, CircleGeometry, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry,
  Scene, Sprite, SpriteMaterial, SRGBColorSpace, type PerspectiveCamera, type Vector3, type WebGLRenderer,
} from 'three'
import type { PresentationFrame } from '../flex/playback/observers.ts'
import { actionTitle } from '../flex/playback/actionTitle.ts'
import { t } from '../i18n.ts'

type Identity = { name?: string; part?: string; slot?: string; held?: boolean }
type Subject = { id: string; well?: string }
type Caption = { title: string; part: string; status: string; notice?: string; warning: boolean }

/** Never infer a volume from the animation. Use the selected well of this
 * sampled object only, and mark an estimated quantity at the point of use. */
export function describeLabel(f: PresentationFrame, subject: Subject, instance: Identity | undefined,
  diagnostics: boolean, name?: (part: string) => string): Caption {
  const { action, phase, query, timeMs } = f
  const { id, well } = subject
  const heading=actionTitle(query,action)
  const step = t(heading.label,heading.en)
  const detail = phase && t(phase.label, phase.en)
  const range=heading.first===heading.last ? String(action.step) : heading.first+'–'+heading.last
  const title = '#' + range + '  ' + step
  const part = (instance?.part && name?.(instance.part)) || instance?.name || t('当前部件', 'Active part')
  const liquid = well && query.getLiquid(id, well, timeMs)
  const slot = instance?.slot
  const location = instance?.held ? t('转移中', 'In transit') :
    slot === 'extension' ? t('扩展座', 'Extension mount') :
    slot === 'left' ? t('左侧', 'Left mount') : slot === 'right' ? t('右侧', 'Right mount') : slot
  const amount = liquid && ((liquid.estimated ? t('估算 ', 'Est. ') : '') +
    Number(liquid.volume.toFixed(2)) + ' µL')
  const site=id===action.actor && action.subject!==id ? action.well : undefined
  const address=[location,well].filter(Boolean).join(' / ')+(site?' → '+site:'')
  const phaseText=detail && detail.toLowerCase()!==step.toLowerCase() && !address && detail
  const status = [address,amount,phaseText].filter(Boolean).join('  ·  ')
  const issues = diagnostics ? query.getDiagnostics(timeMs).filter(d =>
    d.step === action.step || d.subject === id) : []
  const notice = issues.find(d=>d.severity==='error') ?? issues.find(d=>d.severity==='warning') ?? issues[0]
  return { title, part, status, notice: notice && t(notice.detail, notice.detailEn),
    warning: !!notice && notice.severity !== 'info' }
}

const panel = 264
const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x))

// Prefer the left side to keep the on-device display clear. On a narrow
// viewport use the opposite side, or place the label above/below the point.
export function labelLayout(width: number, height: number, x: number, y: number, lines: number, avoid?:{x:number;y:number}) {
  const scale = clamp(Math.min(width / 500, height / 470), .8, 1)
  const w = Math.min(panel * scale, width - 20), h = (16 + lines * 20) * scale
  const gap = clamp(height * .102, 36, 106) * scale
  const top = Math.min(height * .18, 72), bottom = height - Math.min(height * .31, 158)
  const side = x >= w + gap + 10 ? -1 : width - x >= w + gap + 10 ? 1 : 0
  let left = x + (side > 0 ? gap : side < 0 ? -w - gap : -w / 2)
  let upper = y - h - gap
  if (upper < top) upper = side !== 0 ? y - h / 2 : y + gap
  left = clamp(left, 10, width - w - 10)
  upper = clamp(upper, top, bottom - h)
  if (avoid && avoid.x>=left-16 && avoid.x<=left+w+16 && avoid.y>=upper-16 && avoid.y<=upper+h+16) {
    // On a wide sweep the other endpoint can land under the caption.
    const above=Math.min(y,avoid.y)-h-20, below=Math.max(y,avoid.y)+20
    if (above>=top) upper=above
    else if (below+h<=bottom) upper=below
    else if (Math.max(x,avoid.x)+20+w<=width-10) left=Math.max(x,avoid.x)+20
    else if (Math.min(x,avoid.x)-20-w>=10) left=Math.min(x,avoid.x)-20-w
  }
  return { left, upper, w, h, edgeX: clamp(x, left + 8, left + w - 8),
    edgeY: clamp(y, upper + 8, upper + h - 8) }
}

function drawLine(ctx: CanvasRenderingContext2D, text: string, y: number, color: string,
  font: string, x = 14) {
  ctx.font = font + ' system-ui, sans-serif'
  ctx.fillStyle = color
  const available = panel - 12 - x
  if (ctx.measureText(text).width > available) {
    const chars = Array.from(text.slice(0, 100))
    while (chars.length && ctx.measureText(chars.join('') + '…').width > available) chars.pop()
    text = chars.join('') + '…'
  }
  ctx.fillText(text, x, y)
}

/** A single lazily created label. Its projected anchor is in the world, while
 * its glyphs and leader are composed after depth of field and before the HUD. */
export function replayLabel() {
  const surface = document.createElement('canvas')
  const maxHeight = 96
  surface.width = panel * 2
  surface.height = maxHeight * 2
  const ctx = surface.getContext('2d')!
  ctx.scale(2, 2)
  const map = new CanvasTexture(surface)
  map.colorSpace = SRGBColorSpace
  const style = { depthTest: false, depthWrite: false, toneMapped: false, transparent: true, fog: false }
  const card = new Sprite(new SpriteMaterial({ ...style, map }))
  const accent = new MeshBasicMaterial({ ...style, color: '#57e7d3' })
  const point = new Mesh(new CircleGeometry(4, 20), accent)
  const line = new Mesh(new PlaneGeometry(1, 1.4), accent)
  const overlay = new Scene()
  overlay.name = 'replay-annotation'
  const ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 2)
  ortho.position.z = 1
  overlay.add(line, point, card)
  card.renderOrder = 1
  let previous = '', caption: string | undefined
  function paint(text: Caption, lines: number) {
    const key = [text.title, text.part, text.status, text.notice].filter(Boolean).join('\n')
    caption = key
    const stamp = key + text.warning
    if (stamp === previous) return
    previous = stamp
    const h = 16 + lines * 20
    ctx.clearRect(0, 0, panel, maxHeight)
    map.repeat.y = h / maxHeight
    map.offset.y = 1 - map.repeat.y
    ctx.beginPath()
    ctx.roundRect(.5, .5, panel - 1, h - 1, 12)
    ctx.fillStyle = 'rgba(7,22,35,.94)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(192,224,239,.32)'
    ctx.stroke()
    ctx.textBaseline = 'middle'
    const color = text.warning ? '#ffbf6b' : '#57e7d3'
    accent.color.set(color)
    ctx.beginPath()
    ctx.arc(17, 18, 3.5, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    drawLine(ctx, text.title, 18, '#ffffff', '600 14px', 28)
    drawLine(ctx, text.part, 38, '#d7e4f1', '500 13px')
    if (text.status) drawLine(ctx, text.status, 58, '#90f1e4', '500 13px')
    if (text.notice) drawLine(ctx, text.notice, h - 18, color, '600 12px')
    map.needsUpdate = true
  }
  let bounds:ReturnType<typeof labelLayout>|undefined
  function hide() {
    bounds=undefined
    caption = undefined
  }
  function show(camera: PerspectiveCamera, canvas: {clientWidth: number; clientHeight: number},
    anchor: Vector3, text: Caption, companion?:Vector3) {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (w < 100 || h < 150) return hide()
    camera.updateMatrixWorld()
    const projected = anchor.clone().project(camera)
    if (!(Math.max(Math.abs(projected.x), Math.abs(projected.y), Math.abs(projected.z)) <= 1)) return hide()
    const x = (1 + projected.x) * w / 2, y = (1 - projected.y) * h / 2
    const lines = 2 + Number(!!text.status) + Number(!!text.notice)
    const other=companion?.clone().project(camera)
    const box = labelLayout(w,h,x,y,lines,other && {x:(1+other.x)*w/2,y:(1-other.y)*h/2})
    bounds=box
    paint(text, lines)
    if (ortho.right !== w / 2 || ortho.top !== h / 2) {
      ortho.right = w / 2
      ortho.left = -w / 2
      ortho.top = h / 2
      ortho.bottom = -h / 2
      ortho.updateProjectionMatrix()
    }
    point.position.set(x - w / 2, h / 2 - y, 0)
    line.position.set((x + box.edgeX - w) / 2, (h - y - box.edgeY) / 2, 0)
    line.rotation.z = Math.atan2(y - box.edgeY, box.edgeX - x)
    line.scale.x = Math.hypot(box.edgeX - x, y - box.edgeY)
    card.position.set(box.left + (box.w - w) / 2, (h - box.h) / 2 - box.upper, 0)
    card.scale.set(box.w, box.h, 1)
  }
  return {
    show, hide, get bounds(){return bounds}, get caption() { return caption },
    render(renderer: WebGLRenderer) {
      if (caption) renderer.render(overlay, ortho)
    },
    dispose() {
      hide()
      map.dispose()
      card.material.dispose()
      accent.dispose()
      point.geometry.dispose()
      line.geometry.dispose()
    },
  }
}
