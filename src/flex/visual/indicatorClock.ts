import type { MeshStandardMaterial } from 'three'

// The 10.1.0 status bar uses two sinusoidal ramps of 1000 ms each.
// Blinking is a display effect. Device time can be paused or running backwards.
export function pulseLevel(elapsed: number) {
  return .5 + .5 * Math.cos(Math.PI * elapsed / 1000)
}

/** One animation subscription per Flex, only while at least one LED pulses.
 * Browser rAF suspends with a hidden tab. No device motion or session tick here. */
export function indicatorClock(invalidate: () => void) {
  const active = new Map<MeshStandardMaterial, { start: number, peak: number }>()
  let request: number | undefined
  let next = 0
  function animate(now: number) {
    request = undefined
    if (!active.size) return
    if (now >= next) {
      for (const [material, wave] of active) {
        material.emissiveIntensity = wave.peak * pulseLevel(now - wave.start)
      }
      next = now + 40
      invalidate()
    }
    request = requestAnimationFrame(animate)
  }
  return (mat: MeshStandardMaterial, peak: number, pulse = false) => {
    if (pulse && typeof requestAnimationFrame === 'function') {
      if (active.get(mat)?.peak === peak) return
      active.set(mat, { peak, start: performance.now() })
      if (request === undefined) request = requestAnimationFrame(animate)
    } else if (active.delete(mat) && !active.size && request !== undefined) {
      cancelAnimationFrame(request)
      request = undefined
      next = 0
    }
    mat.emissiveIntensity = peak
  }
}
export type LampBrightness = ReturnType<typeof indicatorClock>
