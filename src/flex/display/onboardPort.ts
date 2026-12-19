import type { Preparation, ProtocolEntry } from '../playback/library.ts'

/** Read the current projection on demand. One-based step numbers match the outer timeline. */
export type OnboardRun = Readonly<{
  id: string
  title: string
  status: 'running' | 'paused' | 'waiting' | 'completed' | 'failed'
  step: number
  total: number
  elapsedMs: number
  percent: number
  issue?: string
  actionAt(step: number): Readonly<{ label: string; en: string }> | undefined
}>

export type OnboardPlayback = {
  list(): readonly ProtocolEntry[]
  detail(id: string): { entry: ProtocolEntry; check: Preparation } | undefined
  start(id: string, strategy: 'verify' | 'simulate'): Promise<boolean>
  run(): OnboardRun | undefined
  toggle(): void
  cancel(): Promise<boolean>
  exit(): Promise<boolean>
  importFile(): void
}
