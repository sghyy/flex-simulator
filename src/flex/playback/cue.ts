import type { AnalysisCommand } from './types.ts'
import type { Segment, MotionEvent } from '../timeline/clip.ts'

export type Cue = {
  command: AnalysisCommand
  start: number
  end: number
  /** Pause when crossing this cue during continuous playback, never during a seek. */
  pause: boolean
  issue?: string
  segments?:readonly Segment[]
  events?:readonly MotionEvent[]
  timing?: 'estimated'|'recorded'|'state'|'endpoint'
  stroke?: {start:number;end:number;estimated:boolean}
}
