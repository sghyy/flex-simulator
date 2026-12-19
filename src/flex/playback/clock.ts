import type { Cue } from './timeline.ts'

/** Absolute time in ms. Scrubbing never replays historical side effects. */
export class PlaybackClock {
  readonly cues: readonly Cue[]
  readonly duration: number
  private anchor?: number
  private anchorTime = 0
  private cursor = 0
  private position = 0
  private rate = 1
  private running = false
  private pauses: number[]
  private stop = 0
  constructor(recording: { cues: readonly Cue[], duration: number }) {
    this.cues = recording.cues
    this.duration = recording.duration
    this.pauses = this.cues.filter(c => c.pause).map(c => c.start)
  }
  get time() { return this.position }
  get speed() { return this.rate }
  get index() { return this.cursor }
  get cue() { return this.cues[this.cursor] }
  get playing() { return this.running }
  get ended() { return this.position >= this.duration }
  private place(ms: number) {
    this.position = Math.max(0, Math.min(ms, this.duration))
    let lo = 0, hi = this.cues.length
    while (lo + 1 < hi) {
      const mid = (hi + lo) >>> 1
      if (this.cues[mid].start <= this.position) lo = mid
      else hi = mid
    }
    this.cursor = lo
  }
  seek(ms: number) {
    if (!Number.isFinite(ms)) return
    this.place(ms)
    this.anchor = undefined
    let lo = 0, hi = this.pauses.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.pauses[mid] <= this.position) lo = mid + 1
      else hi = mid
    }
    this.stop = this.pauses[lo] ?? this.duration
    if (this.ended) this.running = false
  }
  step(direction: -1 | 1) {
    this.pause()
    const at = this.index + direction
    this.seek(at < 0 ? 0 : this.cues[at]?.start ?? this.duration)
  }
  setSpeed(speed: number) {
    if (!Number.isFinite(speed) || speed <= 0) return
    this.rate = speed
    this.anchor = undefined
  }
  play() {
    if (this.ended) this.seek(0)
    this.running = true
    this.seek(this.time)
  }
  pause() { this.running = false }
  tick(now: number) {
    if (!this.running) return
    if (this.anchor === undefined) {
      this.anchor = now
      this.anchorTime = this.position
    }
    this.place(Math.min(this.stop, this.anchorTime + Math.max(0, now - this.anchor) * this.rate))
    if (this.time >= this.stop) this.running = false
  }
}
