import type { ProtocolDetails } from '../playback/protocolDetails.ts'
import type { RunIntervention } from '../playback/interventions.ts'
export type { RunIntervention }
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
  intervention?: RunIntervention
  delay?: Readonly<{seconds: number; remainingMs: number; message?: string; skippable?: boolean}>
  actionAt(step: number): Readonly<{ label: string; en: string; kind?: string; message?: string; delay?: Readonly<{seconds:number;message?:string}> }> | undefined
}>

export type OnboardPlayback = {
  list(): readonly ProtocolEntry[]
  selected?(id: string): void
  detail(id: string): { entry: ProtocolEntry; check: Preparation; details?: ProtocolDetails; strategy: 'verify'|'simulate' } | undefined
  strategy(): 'verify' | 'simulate'
  ensureDetails(id: string): Promise<void>
  start(id: string): Promise<boolean>
  run(): OnboardRun | undefined
  toggle(): void
  skipWait?(step:number): void
  cancel(): Promise<boolean>
  exit(): Promise<boolean>
  importFile(): void
}
