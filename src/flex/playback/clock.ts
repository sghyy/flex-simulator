import type { Cue } from './cue.ts'
import { lastAt } from '../timeline/navigation.ts'

/** Absolute time in ms. Scrubbing never replays historical side effects. */
export class PlaybackClock {
  /** Optional stop for inspecting one clip. Never seek backward to a stale boundary. */
  previewEnd?: number
  readonly cues: readonly Cue[]
  readonly duration: number
  private anchor?: number
  private anchorTime = 0
  private cursor = 0
  private position = 0
  private rate = 1
  private waitRate = 1
  private waits: {start:number;end:number;wall:number;until:number}[]=[]
  private running = false
  private backwards = false
  private section?: Readonly<{start:number;end:number}>
  private wrapping=false
  private readonly starts: number[]
  private pauses: number[]
  private stop = 0
  constructor(recording: { cues: readonly Cue[], duration: number }) {
    this.cues = recording.cues
    this.duration = recording.duration
    this.pauses = []
    this.starts = this.cues.map(c => {
      if (c.pause) this.pauses.push(c.start)
      return c.start
    })
  }
  get time() { return this.position }
  get speed() { return this.rate }
  get waitSpeed() { return this.waitRate }
  // Map only resolved waits onto a faster viewing clock. Both directions
  // use the same monotone transform, including frames spanning several waits.
  setWaitSpeed(rate:number) {
    if(!Number.isFinite(rate)||rate<1||rate===this.waitRate)return
    this.waitRate=rate
    this.anchor=undefined
    this.waits=[]
    if(rate===1)return
    let saved=0
    for(const {command,start,end,issue,wait,pause} of this.cues){
      if(issue||pause||!(command.commandType==='waitForDuration'||wait && !wait.unknown && wait.ms>0))continue
      const wall=start-saved,until=wall+(end-start)/rate
      this.waits.push({start,end,wall,until})
      saved=end-until
    }
  }
  private viewed(t:number){
    if(!this.waits.length)return t
    const span=this.waits[lastAt(this.waits,t,w=>w.start)]
    return !span?t:t<span.end?span.wall+(t-span.start)/this.waitRate:span.until+(t-span.end)
  }
  private recorded(t:number){
    if(!this.waits.length)return t
    const span=this.waits[lastAt(this.waits,t,w=>w.wall)]
    return !span?t:t<span.until?span.start+(t-span.wall)*this.waitRate:span.end+(t-span.until)
  }
  get index() { return this.cursor }
  get cue() { return this.cues[this.cursor] }
  get reversed(){return this.backwards}
  get loop(){return this.section}
  get atLimit(){return !this.section && (this.backwards?this.time<=0:this.ended)}
  get playing() { return this.running }
  get ended() { return this.position >= this.duration }
  /** Hover and touch previews use exactly the same boundary rule as seek. */
  indexAt(ms: number) {
    return Math.max(0, lastAt(this.starts, ms, value => value))
  }
  private place(ms: number) {
    this.position = Math.max(0, Math.min(ms, this.duration))
    this.cursor = this.indexAt(this.position)
  }
  seek(ms: number) {
    if (!Number.isFinite(ms)) return
    this.place(ms)
    this.anchor = undefined
    this.wrapping=false
    if(this.section && (this.time<this.section.start || this.time>this.section.end))this.section=undefined
    this.stop = this.pauses[lastAt(this.pauses, this.position, at => at)+1] ?? this.duration
    if (this.atLimit) this.running = false
  }
  /** A protocol stop is distinct from a transport pause or an inspection seek. */
  get prompt() {
    if(this.reversed || this.ended || this.cue.issue)return
    if(this.cue.pause && !this.playing && this.time===this.cue.start)return 'confirm'
    if(this.canSkipWait && this.cue.end>this.cue.start && this.cue.command.params?.seconds!==0)return 'timer'
  }
  get canSkipWait(){
    const cue=this.cue
    const wait=cue?.command?.commandType==='waitForDuration'||(cue?.command?.commandType==='waitForTasks'&&
      cue.wait&&!cue.wait.unknown&&cue.wait.ms>0)
    return !!wait&&!this.reversed&&!cue.issue&&this.time<Math.min(cue.end,this.section?.end??Infinity)
  }
  skipWait(){
    if(!this.canSkipWait)return false
    this.previewEnd=undefined
    this.seek(Math.min(this.cue.end,this.section?.end??Infinity))
    if(this.cue.pause || this.cue.issue || this.ended)this.pause()
    return true
  }
  step(direction: -1 | 1) {
    this.pause()
    const at = this.index + direction
    this.seek(at < 0 ? 0 : this.cues[at]?.start ?? this.duration)
  }
  setSpeed(speed: number) {
    if (!Number.isFinite(speed) || speed <= 0) return
    this.rate = speed
    this.anchor = undefined
  }
  // Direction is independent from speed. Reverse samples earlier recorded
  // states. It must not replay forward pauses, cues or device commands.
  setReverse(value:boolean) {
    this.backwards=value
    this.seek(this.time)
  }
  setLoop(start?:number,end?:number){
    if(start===undefined&&end===undefined){
      this.section=undefined
      this.seek(this.time)
      return true
    }
    if(start===undefined||end===undefined||!Number.isFinite(start)||!Number.isFinite(end)
      ||start<0||end>this.duration||end<=start)return false
    this.section=Object.freeze({start,end})
    this.seek(this.time<start||this.time>end?(this.backwards?end:start):this.time)
    return true
  }
  play() {
    const {start,end}=this.section??{start:0,end:this.duration}
    this.seek(this.backwards?(this.time<=start?end:this.time):(this.time>=end?start:this.time))
    this.running=this.duration>0
  }
  pause() { this.running = false }
  tick(now: number) {
    if (!this.running||!Number.isFinite(now)) return
    if(this.section && this.wrapping){
      this.seek(this.backwards?this.section.end:this.section.start)
    }
    if (this.anchor === undefined) {
      this.anchor = now
      this.anchorTime = this.viewed(this.position)
    }
    const elapsed=Math.max(0,now-this.anchor)*this.rate
    const target=elapsed===0?this.position:this.recorded(this.anchorTime+(this.backwards?-elapsed:elapsed))
    if(this.backwards){
      const start=this.section?.start??0
      this.place(Math.max(start,target))
      if(this.time<=start){
        if(this.section)this.wrapping=true
        else this.pause()
      }
      return
    }
    const stop=Math.min(this.stop,this.previewEnd!=null&&this.previewEnd>=this.position?this.previewEnd:Infinity)
    const end=this.section?.end??this.duration
    this.place(Math.min(stop,end,target))
    // Show the boundary frame once before wrapping. A required confirmation
    // at B takes precedence over automatic repetition.
    if(this.time>=stop && (this.time<this.duration || !this.section))this.pause()
    else if(this.section && this.time>=end)this.wrapping=true
  }
}
