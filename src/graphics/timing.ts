import type { Tier } from './settings.ts'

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

// Feed only adjacent frames with camera motion. Short bursts and one-off
// shader work are not a reason to cut quality. Require more proof to step up.
export function adaptation() {
  let times: number[] = []
  let good = 0
  return {
    clear() {
      times = []
      good = 0
    },
    push(ms: number, tier: Tier, limit: number, ceiling: Tier): Tier {
      if (!Number.isFinite(ms) || ms < 1 || ms > 500) return tier
      times.push(ms)
      if (times.length < 30) return tier
      times.sort((a, b) => a - b)
      const typical = times[15],
        slow = times[24] // At least six slow frames out of thirty.
      times = []
      const budget = limit === 30 ? 1000 / 30 : 1000 / 60
      if (typical > Math.max(30, budget * 1.38) || slow > Math.max(47, budget * 1.8)) {
        good = 0
        return tier === 'high' ? 'balanced' : 'low'
      }
      good = typical < budget * 1.1 && slow < budget * 1.35 ? good + 1 : 0
      if (good < 4 || tier === ceiling) return tier
      good = 0
      return tier === 'low' ? 'balanced' : 'high'
    },
  }
}
