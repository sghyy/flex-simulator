import * as T from 'three'
import { layouts, spots, type Area, type Room } from '../bench/layout'
import type { Locale } from '../i18n'
import { benchOrigin, worktopGeometry } from './worktop'

// The unrotated worktop shape uses (X, -Z) metres. Use its actual bounds for
// both the texture and UVs so the drawing stays aligned with spotAt().
function drawPlan(canvas: HTMLCanvasElement, room: Room, english: boolean, { min, max }: T.Box3) {
  const show = room === 'show'
  const w = (max.x - min.x) * 1000
  const depth = (max.y - min.y) * 1000
  const density = show ? 1.5 : 1
  canvas.width = Math.round(w * density)
  canvas.height = Math.round(depth * density)
  const ctx = canvas.getContext('2d')!
  ctx.scale(canvas.width / w, canvas.height / depth)
  ctx.translate(-min.x * 1000, max.y * 1000)
  ctx.lineCap = 'round'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const green = show ? '#94efd2' : '#126354'
  const violet = show ? '#cdbafa' : '#5a4595'
  const gold = show ? '#f3ce90' : '#894d17'
  const red = show ? '#f4aa91' : '#944129'
  const blue = '#345f85'
  const size = show ? 34 : 43
  function line(c: string, x: number, z: number, dx: number, dz: number, dotted = false) {
    ctx.beginPath()
    ctx.setLineDash(dotted ? [12, 12] : [])
    ctx.moveTo(x, z)
    ctx.lineTo(x + dx, z + dz)
    ctx.strokeStyle = c
    ctx.lineWidth = 4
    ctx.stroke()
    ctx.setLineDash([])
  }
  function word(c: string, x: number, z: number, title: string, width: number, px = size) {
    ctx.fillStyle = c
    ctx.font = '600 ' + px + 'px "Segoe UI","Microsoft YaHei UI",sans-serif'
    ctx.fillText(title, x, z, width)
  }
  function frame(c: string, { x, z, w, h }: Area, dotted = false) {
    ctx.beginPath()
    ctx.roundRect(x - w / 2, z - h / 2, w, h, dotted ? 12 : 24)
    ctx.fillStyle = dotted ? c + '13' : show ? c + '22' : '#ffffff62'
    ctx.fill()
    ctx.lineWidth = show ? 3 : 4
    ctx.strokeStyle = c
    ctx.setLineDash(dotted ? [11, 10] : [])
    ctx.stroke()
    ctx.setLineDash([])
  }
  function hatch(x: number, z: number, width: number, h: number) {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, z, width, h, 14)
    ctx.clip()
    ctx.globalAlpha = 0.58
    for (let i = -h; i < width; i += 27) line(red, x + i, z + h, h, -h)
    ctx.restore()
  }
  const { parts, handoff, wide, power, cables, hub, clearance, expansion } = layouts[room]
  function title(color: string, area: Area, label: string, inset: number) {
    word(color, area.x, area.z - area.h / 2 + inset, label, area.w * 0.88, show ? 30 : size)
  }
  frame(green, parts)
  title(green, parts, english ? (show ? 'Parts' : 'Frequent parts') : '常用部件', show ? 66 : 80)
  if (wide) {
    line(green, parts.x - parts.w * 0.39, parts.z - 83, parts.w * 0.78, 0)
    frame(green, wide, true)
    word(green, wide.x, wide.z, english ? 'Wide · reserved' : '宽件预留', wide.w - 24, 34)
  }
  frame(violet, handoff)
  title(violet, handoff, english ? 'Hand-off' : '人工交接', show ? 59 : 80)
  word(violet, handoff.x, handoff.z - (show ? 28 : 69), 'OFF_DECK', handoff.w * 0.85, show ? 23 : 34)
  for (const place of spots(room)) {
    const { id, kind, x, z, w } = place
    const c = kind === 'parts' ? green : violet
    const label = kind === 'parts' ? id.slice(1).padStart(2, '0') : id.toUpperCase()
    frame(c, place, true)
    word(c, x, z, '+ ' + label, w - 20, show ? 31 : 36)
  }

  if (power) {
    frame(gold, power)
    title(gold, power, english ? 'Module power' : '模块电源', 53)
    const start = power.x + power.w / 2 + 5
    line(gold, start, cables.z + 49, cables.x - cables.w / 2 - start - 21, 0, true)
  }
  frame(gold, cables)
  if (show) {
    ctx.save()
    ctx.translate(cables.x + cables.w / 2 - 32, cables.z)
    ctx.rotate(-Math.PI / 2)
    word(gold, 0, 0, english ? 'Power' : '电源', cables.h - 24, 30)
    ctx.restore()
  } else {
    const pathX = (cables.x - cables.w / 2 + hub.x - hub.w / 2) / 2
    word(gold, pathX, cables.z, english ? 'Cable path' : '后部走线', cables.w * 0.42)
  }
  frame(gold, hub, true)
  word(gold, hub.x - 109, hub.z, 'Hub', 84, show ? 30 : 36)
  const source = show ? hub : cables
  const start = source.x + source.w / 2 + 10
  const end = clearance.x - clearance.w / 2 - 110
  const z = source.z + (show ? 6 : 46)
  line(gold, start, z, end - start, 0, true)
  line(gold, end, z, 0, clearance.z - clearance.h / 2 - z - (show ? 109 : 74), true)

  frame(red, clearance)
  const { x, z: centre, w: width, h } = clearance
  if (show) {
    hatch(x - width * 0.28, centre - h * 0.42, width * 0.56, h * 0.36)
    ctx.save()
    ctx.translate(x, centre + h * 0.24)
    ctx.rotate(-Math.PI / 2)
    word(red, 0, 0, english ? 'Keep clear' : '塔门留空', h * 0.42, 31)
    ctx.restore()
  } else {
    title(red, clearance, english ? 'Clearance' : '塔门留空', 81)
    hatch(x - width * 0.35, centre - h * 0.2, width * 0.7, h * 0.58)
  }
  if (expansion) {
    frame(blue, expansion)
    title(blue, expansion, english ? 'Peripherals' : '外设区', 80)
    const bay = { ...expansion, z: expansion.z + 47, w: expansion.w * 0.78, h: expansion.h * 0.46 }
    frame(blue, bay, true)
  }
}

// A separate outline keeps selection changes off the large lettering texture.
function makeOutline() {
  function box(x: number, z: number, r: number) {
    const s = new T.Shape()
    s.moveTo(x - r, z)
    s.lineTo(-x + r, z)
    s.quadraticCurveTo(-x, z, -x, z - r)
    s.lineTo(-x, -z + r)
    s.quadraticCurveTo(-x, -z, -x + r, -z)
    s.lineTo(x - r, -z)
    s.quadraticCurveTo(x, -z, x, -z + r)
    s.lineTo(x, z - r)
    s.quadraticCurveTo(x, z, x - r, z)
    return s
  }
  const border = box(0.5, 0.5, 0.14)
  border.holes.push(box(0.45, 0.43, 0.08))
  const mesh = new T.Mesh(
    new T.ShapeGeometry(border, 6).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ depthWrite: false, toneMapped: false, transparent: true }),
  )
  mesh.name = 'Selected workbench spot'
  mesh.layers.set(1)
  return mesh
}

export function makeBenchPlan() {
  const root = new T.Group()
  root.position.copy(benchOrigin)
  root.position.y += 0.0006
  root.name = 'Workbench markings'
  root.visible = false
  let room: Room = 'show'
  let lang: Locale
  let panel: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial> | undefined
  let rendered: Room | undefined
  let focus: string | null = null
  let outline: ReturnType<typeof makeOutline> | undefined
  function syncFocus() {
    const place = spots(room).find(({ id }) => id === focus)
    if (!place || !panel) {
      outline?.removeFromParent()
      return
    }
    outline ??= makeOutline()
    outline.material.color.set(room === 'show' ? '#85fff7' : '#008482')
    outline.position.set(place.x / 1000, 0.0001, place.z / 1000)
    outline.scale.set((place.w + 24) / 1000, 1, (place.h + 24) / 1000)
    if (outline.parent !== panel) panel.add(outline)
  }
  function setFocus(id: string | null) {
    if (id === focus) return false
    focus = id
    syncFocus()
    return root.visible
  }
  function set(visible: boolean, language: Locale) {
    const changed = root.visible !== visible
    root.visible = visible
    if (!visible) return changed
    if (panel && rendered === room && lang === language) return changed
    const geometry = worktopGeometry(room === 'show')
    geometry.computeBoundingBox()
    const bounds = geometry.boundingBox!
    const { min, max } = bounds
    const canvas = document.createElement('canvas')
    drawPlan(canvas, room, language === 'en-US', bounds)
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 4
    const pos = geometry.attributes.position
    const uv = geometry.attributes.uv
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) - min.x) / (max.x - min.x), (pos.getY(i) - min.y) / (max.y - min.y))
    }
    const mat = new T.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
    if (panel) {
      root.remove(panel)
      panel.geometry.dispose()
      panel.material.map?.dispose()
      panel.material.dispose()
    }
    panel = new T.Mesh(geometry.rotateX(-Math.PI / 2), mat)
    panel.layers.set(1)
    panel.renderOrder = -1
    root.add(panel)
    rendered = room
    lang = language
    syncFocus()
    return true
  }
  return {
    root,
    set,
    setFocus,
    environment(id: Room) {
      room = id
      if (root.visible) set(true, lang)
    },
  }
}
