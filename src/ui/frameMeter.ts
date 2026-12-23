// Sample completed application draws, including animation and capped rates.
// Never request a frame for the meter: the scene sleeps when input stops.
export function frameMeter(node: HTMLElement) {
  let start = 0, count = 0, last = 0
  let idle: ReturnType<typeof setTimeout> | undefined
  let details: (() => string) | undefined
  function reset() {
    clearTimeout(idle)
    idle = undefined
    start = count = last = 0
    node.textContent = '— FPS' + (details?.() ?? '')
  }
  function settle() {
    const remaining = last + 1200 - performance.now()
    if (remaining > 0) idle = setTimeout(settle, Math.ceil(remaining))
    else reset()
  }
  function sample(now: number, visible: boolean, describe?: () => string) {
    details = visible ? describe : undefined
    if (!visible) {
      if (!node.hidden) {
        node.hidden = true
        reset()
      }
      return
    }
    if (node.hidden) node.hidden = false
    if (!last || now - last > 1200) {
      reset()
      start = now
    } else {
      count++
      const elapsed = now - start
      if (elapsed >= 500) {
        const interval = elapsed / count
        node.textContent = Math.round(1000 / interval) + ' FPS  ·  ' + interval.toFixed(1) + ' ms' + (details?.() ?? '')
        start = now
        count = 0
      }
    }
    last = now
    idle ??= setTimeout(settle, 1200)
  }
  return { sample, reset }
}
