import { requirements, type Requirements } from './requirements.ts'
import { showcase } from './showcase.ts'
import { recordingData } from './source.ts'
import type { Recording } from './timeline.ts'

type LiquidLabel = Readonly<{ name: string; color?: string }>
export type ProtocolEntry = Requirements & Readonly<{
  id: string
  title: string
  author?: string
  description?: string
  createdAt?: string
  filename: string
  builtin: boolean
  importedAt: number
  lastUsed?: number
  steps: number
  durationMs: number
  hasParameters: boolean
  liquids?: readonly LiquidLabel[]
  stop?: Readonly<{ step: number; issue: string }>
}>

const label = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

// CLI AnalyzeResults and server CompletedAnalysis share the recording but
// the latter may have no metadata or creation date. Never substitute import
// time for the creation date, or expose runtime parameter names and values.
export function describe(movie: Recording, input: unknown, filename: string, id: string, importedAt: number): ProtocolEntry {
  const data = recordingData(input)
  const metadata = object(data.metadata)
  const liquids: LiquidLabel[] = []
  if (Array.isArray(data.liquids)) for (const value of data.liquids) {
    const liquid = object(value), name = label(liquid.displayName), color = label(liquid.displayColor)
    if (name) liquids.push(Object.freeze({ name, ...(color && /^#[a-fA-F0-9]{6}$/.test(color) && { color }) }))
  }
  const created = label(data.createdAt)
  const last = movie.cues.at(-1)
  return Object.freeze({
    id, filename, builtin: id === showcase.id, importedAt,
    title: label(movie.title) ?? filename,
    author: label(metadata.author), description: label(metadata.description),
    createdAt: created && Number.isFinite(Date.parse(created)) ? created : undefined,
    steps: movie.count, durationMs: movie.duration,
    hasParameters: Array.isArray(data.runTimeParameters) && data.runTimeParameters.length > 0,
    ...(liquids.length && { liquids: Object.freeze(liquids) }),
    ...(last?.issue && { stop: Object.freeze({ step: last.command.index + 1, issue: last.issue }) }),
    ...requirements(movie),
  })
}
