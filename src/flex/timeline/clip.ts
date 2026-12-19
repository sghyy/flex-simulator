/** Times inside a clip are local milliseconds. Sampling never mutates a scene. */
/** Offline scene evidence only. A difference never changes the recording outcome. */
export type Difference = Readonly<{
  code: string
  subject: string
  detail: string
  detailEn: string
  evidence: 'recorded' | 'inferred'
  severity?: 'error' | 'warning' | 'info'
  untilMs?: number
  mouth?: string
  well?: string
}>
export type Caption = Readonly<{kind: string; label: string; en: string; differences?:readonly Difference[]}>
export type MotionEvent = Caption & {at: number}
export type Segment = Caption & {start: number; end: number}
export type MotionClip<T> = Readonly<{
  duration: number
  endState: T
  events: readonly MotionEvent[]
  segments: readonly Segment[]
  sample(ms: number): T
}>
export const caption = (kind:string,label:string,en:string):Caption => ({kind,label,en})
export function clip<T>(duration:number, read:(ms:number)=>T, name:Caption, events:readonly MotionEvent[]=[]):MotionClip<T> {
  if (!Number.isFinite(duration) || duration<0 || events.some(e=>!(e.at>=0 && e.at<=duration))) throw Error('Invalid motion interval')
  const endState=read(duration)
  return {duration, endState, events, segments:[{...name,start:0,end:duration}],
    sample: ms=>ms>=duration ? endState : read(Math.max(0,ms))}
}
// Marker timestamps are exported as origin + (offset + local). Reverse
// subtraction loses low bits in a long recording and can leave the old parent
// on screen at the exact ownership boundary. Match the forward sum instead
// of advancing the clock by an epsilon (which could swallow an earlier frame).
export function sampleAt<T>(action:MotionClip<T>, ms:number, origin:number, offset=0):T {
  if(ms>=origin+(offset+action.duration))return action.endState
  for(const event of action.events)if(ms===origin+(offset+event.at))return action.sample(event.at)
  for(const segment of action.segments)if(ms===origin+(offset+segment.start))return action.sample(segment.start)
  return action.sample(ms-(origin+offset))
}
export function sequence<T>(...clips: MotionClip<T>[]): MotionClip<T> {
  if (!clips.length) throw Error('Missing motion')
  const events:MotionEvent[]=[],segments:Segment[]=[]
  let duration=0
  const starts=clips.map(c=>{
    const offset=duration
    for (const e of c.events) events.push({...e,at:e.at+offset})
    for (const s of c.segments) segments.push({...s,start:s.start+offset,end:s.end+offset})
    duration+=c.duration
    return offset
  })
  return {duration,events,segments,endState:clips.at(-1)!.endState,sample(ms) {
    let lo=0,hi=clips.length
    while(lo+1<hi){const mid=(lo+hi)>>>1;if(starts[mid]<=ms)lo=mid;else hi=mid}
    return sampleAt(clips[lo],ms,0,starts[lo])
  }}
}
export function together<A,B,T>(a:MotionClip<A>,b:MotionClip<B>,mix:(a:A,b:B)=>T): MotionClip<T> {
  return {duration:Math.max(a.duration,b.duration),events:[...a.events,...b.events].sort((a,b)=>a.at-b.at),
    segments:[...a.segments,...b.segments].sort((a,b)=>a.start-b.start),
    endState:mix(a.endState,b.endState),sample:ms=>mix(a.sample(ms),b.sample(ms))}
}
