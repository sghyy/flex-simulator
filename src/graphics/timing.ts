// requestAnimationFrame still belongs to the browser. Only skip callbacks when
// the user has set an additional ceiling. Keep the phase across fractional Hz.
export function frameGate() {
  let due = 0,
    previousLimit = -1
  return (now: number, limit: number) => {
    if (!limit) {
      previousLimit = 0
      return true
    }
    const step = 1000 / limit
    if (limit !== previousLimit || now - due > step) {
      due = now
      previousLimit = limit
    }
    if (now + 0.65 < due) return false
    due += step
    return true
  }
}

// Observe consecutive active frames. An idle gap, camera pause, load or
// context change invalidates the window. This never writes a graphics option.
export function slowFrames() {
  let count = 0, elapsed = 0, slow = 0, warned = false
  function clear() { count = elapsed = slow = 0 }
  return {
    clear,
    push(ms: number) {
      if (warned) return false
      if (!Number.isFinite(ms) || ms < 1 || ms > 400) {
        clear()
        return false
      }
      elapsed += ms
      count++
      if (ms > 50) slow++
      if (elapsed < 3500) return false
      warned = count >= 10 && slow >= count * 0.75 && elapsed > 50 * count
      clear()
      return warned
    },
  }
}
