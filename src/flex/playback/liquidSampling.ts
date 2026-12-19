import { lastAt } from '../timeline/navigation.ts'
import type { Cue } from './timeline.ts'
import type { LiquidSample, LiquidTrack } from './liquidTypes.ts'

/** The same command index and exact boundaries as the main playback clock.
 * The ledger does not advance while approaching a well or scrubbing. */
export function liquidSampler(cues:readonly Cue[], track:LiquidTrack) {
  return (ms:number):LiquidSample=>{
    const index=lastAt(cues,ms,c=>c.start)
    const cue=cues[index]
    const stroke=cue?.stroke
    const clearAt=cue?.events?.find(e=>e.kind==='release'||e.kind==='detach'||e.kind==='attach')?.at
    const progress=!cue||cue.issue ? 0 : ms>=cue.end||clearAt!==undefined&&ms>=clearAt?1 :
      stroke&&ms>stroke.start ? (ms-stroke.start)/(stroke.end-stroke.start) : 0
    const active=track.change(index)
    const differences=cue?.events?.flatMap(e=>e.kind==='diagnostic'&&ms>=e.at?
      e.differences?.filter(d=>ms<(d.untilMs??cue.end))??[]:[])??[]
    return {...track.sample(index,progress),active,differences}
  }
}
