import type { buildMachine } from '../visual/machine.ts'

/** A recorded step. Coordinates and identifiers remain in their original analysis space. */
export type AnalysisCommand = {
  index: number
  id: string
  commandType: string
  status: string
  params: Record<string, any>
  result: Record<string, any>
  error?: Record<string, any>
  key?: string
}

export type PlaybackMachine = ReturnType<typeof buildMachine>
