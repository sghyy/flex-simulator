import type { Cue } from './timeline.ts'
import { lastAt } from '../timeline/navigation.ts'

/** Absolute time in ms. Scrubbing never replays historical side effects. */
export class PlaybackClock {
  /** Optional stop for inspecting one clip. Never seek backward to a stale boundary. */
  previewEnd?: number
  readonly cues: readonly Cue[]
  readonly duration: number
  private anchor?: number
  private anchorTime = 0
  private cursor = 0
  private position = 0
  private rate = 1
  private running = false
  private readonly starts: number[]
  private pauses: number[]
  private stop = 0
  constructor(recording: { cues: readonly Cue[], duration: number }) {
    this.cues = recording.cues
    this.duration = recording.duration
    this.pauses = []
    this.starts = this.cues.map(c => {
      if (c.pause) this.pauses.push(c.start)
      return c.start
    })
  }
  get time() { return this.position }
  get speed() { return this.rate }
  get index() { return this.cursor }
  get cue() { return this.cues[this.cursor] }
  get playing() { return this.running }
  get ended() { return this.position >= this.duration }
  /** Hover and touch previews use exactly the same boundary rule as seek. */
  indexAt(ms: number) {
    return Math.max(0, lastAt(this.starts, ms, value => value))
  }
  private place(ms: number) {
    this.position = Math.max(0, Math.min(ms, this.duration))
    this.cursor = this.indexAt(this.position)
  }
  seek(ms: number) {
    if (!Number.isFinite(ms)) return
    this.place(ms)
    this.anchor = undefined
    this.stop = this.pauses[lastAt(this.pauses, this.position, at => at)+1] ?? this.duration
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
    const stop = this.previewEnd != null && this.previewEnd >= this.position
      ? Math.min(this.stop, this.previewEnd) : this.stop
    this.place(Math.min(stop, this.anchorTime + Math.max(0, now - this.anchor) * this.rate))
    if (this.time >= stop) this.running = false
  }
}
