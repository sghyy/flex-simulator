/** Finite, session-owned timers. Device effects can outlive the session. */
export type Task = Readonly<{
  id: string
  runId?: string
  start: number
  end: number
  status: 'running' | 'completed' | 'cancelled'
}>
export class SimulationClock {
  private time = 0
  private factor = 1
  private serial = 0
  private timers = new Map<string, Task>()
  private states = new WeakMap<Task, { status: Task['status'] }>()
  task(id: string) {
    return this.timers.get(id)
  }
  get now() {
    return this.time
  }
  get speed() {
    return this.factor
  }
  set speed(value: number) {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError('Invalid playback speed')
    this.factor = value
  }
  get deadline() {
    let latest = 0
    for (const task of this.timers.values())
      if (task.status === 'running') latest = Math.max(latest, task.end)
    return latest
  }
  get tasks() {
    return [...this.timers.values()]
  }
  create(duration: number, runId?: string) {
    if (!Number.isFinite(duration) || duration < 0 || !Number.isFinite(this.time + duration))
      throw new RangeError('Invalid task duration')
    const id = 'timer-' + ++this.serial
    const state: { status: Task['status'] } = { status: duration ? 'running' : 'completed' }
    const task = Object.freeze({
      id,
      runId,
      start: this.time,
      end: this.time + duration,
      get status() {
        return state.status
      },
    })
    this.states.set(task, state)
    this.timers.set(id, task)
    return id
  }
  remaining(ids: readonly string[], runId?: string) {
    let remaining = 0
    for (const id of ids) {
      const task = this.timers.get(id)
      if (!task || task.runId !== runId || task.status === 'cancelled')
        throw new Error('Unknown or expired task')
      remaining = Math.max(remaining, task.end - this.time)
    }
    return remaining
  }
  cancel(id: string) {
    const task = this.timers.get(id)
    if (task?.status === 'running') this.states.get(task)!.status = 'cancelled'
  }
  release(runId: string) {
    for (const [id, task] of this.timers)
      if (task.runId === runId) {
        this.cancel(id)
        this.timers.delete(id)
      }
  }
  advance(ms: number) {
    if (!Number.isFinite(ms) || ms < 0 || !Number.isFinite(this.time + ms))
      throw new RangeError('Invalid simulation time')
    this.time += ms
    for (const task of this.timers.values())
      if (task.status === 'running' && this.time >= task.end) this.states.get(task)!.status = 'completed'
  }
  /**
   * With no foreground command, an active loop keeps consuming elapsed time.
   * A skip (Infinity) only drains finite deadlines, even alongside a loop.
   * Waiting for input permits background work. The engine gates hard pause
   * before calling this method so a paused single step stays deterministic.
   */
  advanceIdle(deltaMs: number, deviceDeadline = 0, continuous = false): boolean {
    if ((deltaMs !== Infinity && !Number.isFinite(deltaMs)) || deltaMs < 0 ||
        !Number.isFinite(deviceDeadline) || deviceDeadline < 0)
      throw new RangeError('Invalid simulation time')
    const remaining = Math.max(0, this.deadline - this.time, deviceDeadline - this.time)
    const elapsed = deltaMs * this.factor
    const amount = continuous && deltaMs !== Infinity ? elapsed : Math.min(remaining, elapsed)
    if (amount === 0) return false
    this.advance(amount)
    return true
  }
}
