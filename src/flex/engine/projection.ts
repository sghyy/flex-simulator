import type { Step } from '../hardware/plan.ts'

export type Animation = { duration: number; sample(ms: number): void; reset?(): void; commit?(): void }
export type Projection = {
  begin(step: Step): Animation
  changed(): void
  blocked?(): boolean
  fault?(error: Error): void
}

// These clips operate on a view only. A bad clip can be retired while the
// same logical timeline continues. Resource preparation for a layout is
// performed separately, before the layout is published.
export function projectStep(view: Projection, step: Step, report: (error: unknown) => void): Animation {
  let clip: Animation | undefined
  try {
    clip = view.begin(step)
  } catch (error) {
    report(error)
  }
  function reset() {
    const old = clip
    clip = undefined
    if (!old) return
    try {
      if (old.reset) old.reset()
      else old.sample(0)
    } catch (error) { report(error) }
  }
  return {
    duration: clip?.duration ?? 0,
    sample(ms) {
      try { clip?.sample(ms) }
      catch (error) { report(error); reset() }
    },
    reset,
    commit() {
      try { clip?.commit?.() }
      catch (error) { report(error) }
      clip = undefined
    },
  }
}
