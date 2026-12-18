// Data passed to the virtual display. All labels are localized by the host.
export type ParameterValue = boolean | string | number
export type ProtocolParameter = {
  key: string
  name: string
  description: string
  value: ParameterValue
  default: ParameterValue
  min?: number
  max?: number
  options?: readonly { value: string; label: string }[]
}
export type RunOutcome = 'completed' | 'stopped' | 'failed'
export type ProtocolRecord = {
  runId: string
  title: string
  result: RunOutcome
  analysisId?: string
  parameters?: Readonly<Record<string, ParameterValue>>
  startedAt: number // Unix milliseconds
  endedAt: number
  elapsedMs: number // simulated time
  completed: number
  total: number
  error?: string
}
export type SetupRow = {
  slot: string
  part: string
  label: string
  actual: string
  match: boolean
  kind: 'instrument' | 'module' | 'labware' | 'fixture'
}
export type ProtocolView = {
  id: string
  title: string
  description: string
  author: string
  api: string
  pinned: boolean
  params: readonly ProtocolParameter[]
  rows: readonly SetupRow[]
  liquids: readonly string[]
  strategy: 'simulate' | 'verify'
  supported: boolean
  ready: boolean // active preparation matches the installed assembly
  busy: boolean // preparation in progress
  doorOpen: boolean
  canUndo: boolean
  message: string
  phase: 'idle' | 'analyzing' | 'setup' | 'running' | 'paused' | 'waiting' | 'stopping' | RunOutcome
  runId: string
  steps: readonly { key: string; label: string }[]
  index: number // 0-based current step
  elapsedMs: number
  history: readonly ProtocolRecord[] // newest first
  hasTips: boolean
}
export type ProtocolAction =
  | { type: 'set'; key: string; value: ParameterValue }
  | {
      type:
        | 'reset'
        | 'pin'
        | 'analyze'
        | 'apply'
        | 'undo'
        | 'check'
        | 'exitSetup'
        | 'play'
        | 'pause'
        | 'resume'
        | 'stop'
        | 'again'
        | 'dashboard'
        | 'clearTips'
    }
export type ProtocolControls = {
  tick?(): void
  readonly waitingKey?: string
  read(): ProtocolView
  act(action: ProtocolAction): void | Promise<void>
}
