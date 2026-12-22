import type { Screen } from '../flex/display/screen.ts'
import { glassGesture } from './glassGesture.ts'

type Point = { x: number; y: number }
const center = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const span = (a: Point, b: Point) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))

/** A single contact uses the same LCD gesture semantics as the in-world glass.
 * Two contacts enlarge/pan the image only. Never replay either finger as a tap. */
export function zoomGlass(viewport: HTMLElement, screen: Screen, enabled: () => boolean, fit: HTMLButtonElement, updateApp: () => void) {
  const lcd = screen.canvas
  const fingers = new Map<number, Point>()
  let drag: ReturnType<typeof glassGesture> | undefined
  let scale = 1
  let tx = 0, ty = 0
  let pinch: { distance: number; scale: number; origin: Point } | undefined

  function update() {
    const clamp = (v: number, excess: number) => Math.max(-excess, Math.min(excess, v))
    tx = clamp(tx, Math.max(0, (lcd.offsetWidth * scale - viewport.clientWidth) / 2))
    ty = clamp(ty, Math.max(0, (lcd.offsetHeight * scale - viewport.clientHeight) / 2))
    lcd.style.transform = scale === 1 ? '' : 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')'
    fit.hidden = scale === 1
  }

  function reset() {
    cancel()
    tx = ty = 0
    scale = 1
    update()
  }

  function cancel() {
    drag?.cancel()
    drag = undefined
    pinch = undefined
    for (const id of fingers.keys()) {
      if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id)
    }
    fingers.clear()
  }

  function relative(e: PointerEvent): Point {
    const box = viewport.getBoundingClientRect()
    return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 }
  }

  function start(e: PointerEvent) {
    if (!enabled() || e.button !== 0) return
    e.preventDefault()
    viewport.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, relative(e))
    if (fingers.size > 1) {
      drag?.cancel()
      drag = undefined
      if (fingers.size !== 2) return cancel()
      const [a, b] = fingers.values()
      const mid = center(a, b)
      pinch = { distance: span(a, b), scale, origin: { x: mid.x - tx, y: mid.y - ty } }
      return
    }
    const rect = lcd.getBoundingClientRect()
    const x = (e.clientX - rect.left) * lcd.width / rect.width
    const y = (e.clientY - rect.top) * lcd.height / rect.height
    if (x < 0 || y < 0 || x >= lcd.width || y >= lcd.height) return
    const key = screen.pressKey
    drag = glassGesture({
      x: e.clientX, y: e.clientY, width: rect.width, height: rect.height,
      canHold: screen.canHold(x, y),
      current: () => enabled() && key === screen.pressKey,
      tap(held) {
        screen.tap(x, y, held, key)
        updateApp()
      },
      scroll: delta => screen.scroll(delta),
      swipe: delta => screen.swipe(delta),
    })
  }

  function move(e: PointerEvent) {
    if (!fingers.has(e.pointerId)) return
    if (!enabled()) return cancel()
    fingers.set(e.pointerId, relative(e))
    if (!pinch) return drag?.move(e.clientX, e.clientY)
    if (fingers.size !== 2) return
    const [a, b] = fingers.values()
    const mid = center(a, b)
    scale = Math.min(3, Math.max(1, span(a, b) * pinch.scale / pinch.distance))
    tx = mid.x - pinch.origin.x * scale / pinch.scale
    ty = mid.y - pinch.origin.y * scale / pinch.scale
    update()
  }

  function end(e: PointerEvent) {
    if (!fingers.delete(e.pointerId)) return
    if (fingers.size) return
    const gesture = drag
    drag = undefined
    pinch = undefined
    gesture?.finish(e.clientX, e.clientY)
  }
  function drop(e: PointerEvent) {
    if (fingers.has(e.pointerId)) cancel()
  }
  viewport.addEventListener('pointerdown', start)
  viewport.addEventListener('pointermove', move)
  viewport.addEventListener('pointerup', end)
  viewport.addEventListener('pointercancel', drop)
  viewport.addEventListener('lostpointercapture', drop)
  viewport.addEventListener('contextmenu', e => e.preventDefault())
  fit.addEventListener('click', reset)
  return { reset, cancel }
}
