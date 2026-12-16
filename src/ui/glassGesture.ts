// ODD 10.1.0 components/useLongPress sets holdDuration to one second.
// Work in CSS pixels for jitter and native LCD pixels for swipes and scrolling.
export const glassHoldMs = 1000
type GlassInput = {
  x: number
  y: number
  width: number
  height: number
  canHold: boolean
  current(): boolean
  tap(held: boolean): void
  scroll(dy: number): void
  swipe(dx: number): void
}

export function glassGesture(input: GlassInput) {
  let axis: 'x' | 'y' | undefined
  let previousY = input.y
  let active = true
  const started = performance.now()
  const timer = input.canHold ? setTimeout(hold, glassHoldMs) : undefined

  function cancel() {
    active = false
    clearTimeout(timer)
  }
  function hold() {
    if (!active || axis) return
    cancel()
    if (input.current()) input.tap(true)
  }
  function move(x: number, y: number) {
    if (!active) return
    if (!input.current()) return cancel()
    if (!axis) {
      const dx = x - input.x,
        dy = y - input.y
      if (Math.hypot(dx, dy) <= 5) return
      clearTimeout(timer)
      axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    }
    if (axis === 'y' && previousY !== y) {
      input.scroll(((previousY - y) * 600) / Math.max(input.height, 1))
      previousY = y
    }
  }
  function finish(x: number, y: number) {
    move(x, y)
    if (!active) return
    cancel()
    if (axis === 'x') {
      const dx = x - input.x
      if (Math.abs(dx) >= Math.max(16, input.width * 0.08))
        input.swipe((dx * 1024) / Math.max(input.width, 1))
    } else if (!axis) {
      input.tap(input.canHold && performance.now() - started >= glassHoldMs)
    }
  }
  return { move, finish, cancel }
}
