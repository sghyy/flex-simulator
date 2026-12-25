import type { Preparation } from './preparation.ts'
import type { WaitEvidence } from './schedule.ts'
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
  /** Device estimate excludes presentation-only intervals. */
  cost?: {start:number;end:number;unknown:boolean;basis:'recorded'|'model'|'display'|'partial'
    omitted?:Readonly<{start:number;end:number;kind:string}>}
  wait?:WaitEvidence
  preparation?:Preparation
  stroke?: {start:number;end:number;estimated:boolean}
}
