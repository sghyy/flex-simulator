import { createPreparation } from './preparation.ts'
import { createSchedule, milliseconds } from './schedule.ts'
import { conclude, deviceCost, markerMs } from './estimate.ts'
import { interventionKind } from './semantics.ts'
import { recordedSpace } from './space.ts'
import { timing } from '../motion/timing.ts'
import { caption, type Segment, type MotionEvent } from '../timeline/clip.ts'
import type { AnalysisCommand } from './types.ts'
import { buildLayout, registrations } from './layout.ts'
import { createMotionTrack } from './motion.ts'
import { createModuleTrack } from './modules.ts'
import { t } from '../../i18n.ts'
import { routeOf } from './catalogue.ts'
import { fluidTime } from './fluidTime.ts'
import { createLiquidTrack } from './liquidTrack.ts'
import { liquidSampler } from './liquidSampling.ts'
import { annotateLiquids } from './diagnostics.ts'
import { readRecording, acceptedPrefix, layoutForPrefix } from './source.ts'
import type { Cue } from './cue.ts'
export { readRecording } from './source.ts'
export type { Cue } from './cue.ts'

/**
 * Off-line presentation only. The file supplies the order and outcomes. Each track
 * writes absolute visual keys once; neither sampling nor seeking submits a device command.
 */
export function makeRecording(source: unknown, filename?: string) {
  const recording = readRecording(source, filename)
  let prefix=acceptedPrefix(recording)
  // Recompile all tracks together after a late failure. A discarded suffix
  // must never change the visible opening layout or inferred amounts.
  for(;;){
    const {layout,limit,reason}=layoutForPrefix(recording,prefix)
    const movie=compile(recording,layout,limit,reason)
    const last=movie.cues.at(-1)!
    if(!last.issue||last.command.index===limit)return movie
    prefix={limit:last.command.index,reason:last.issue.slice(issuePrefix(last.command).length)}
  }
}

const issuePrefix=(c:AnalysisCommand)=>'#'+(c.index+1)+' · '+(c.commandType||'?')+' · '

function compile({data,commands,title,lifecycle}:ReturnType<typeof readRecording>,layout:ReturnType<typeof buildLayout>,limit:number,reason?:string) {
  const liquids=createLiquidTrack(commands.slice(0,limit),layout,data.liquids)
  const motion = createMotionTrack(layout,liquids)
  const modules = createModuleTrack(layout)
  const cues: Cue[] = []
  const schedule=createSchedule()
  const observe=createPreparation()
  let deviceMs=0
  let time = 0
  let opening=true
  for (const command of commands) {
    const { commandType: type, params } = command
    const start = time
    if(command.index===limit){
      cues.push({command,start,end:start,pause:false,issue:issuePrefix(command)+reason,segments:[],events:[],timing:'state'})
      break
    }
    let issue: string | undefined
    const segments:Segment[]=[],events:MotionEvent[]=[]
    let origin:Cue['timing']='state'
    let stroke:Cue['stroke'],cost:Cue['cost'],barrier:Cue['wait'],preparation:Cue['preparation']
    const undoMotion=motion.checkpoint(),undoModule=modules.checkpoint(command)
    const pause = interventionKind(command) !== undefined
    try {
      const mode=routeOf(type)
      preparation=observe(command)
      barrier=schedule(command,deviceMs,pause)
      // A timer submission gets a seekable marker, but consumes no device
      // time. Fit that marker inside its immediately following visual wait.
      const prior=cues.at(-1)
      const overlap=prior?.command.commandType==='createTimer' &&
        barrier?.producers.includes(prior.command.index) ? prior.end-prior.start : 0
      const waitMs=barrier && (barrier.ms>overlap?barrier.ms-overlap:
        barrier.unknown?timing.thermalWait:markerMs)
      const move = motion.decode(command, start, preparation)
      const action=motion.clip()
      const parallel=type==='flexStacker/store'||type==='flexStacker/retrieve'
      const moduleStart=parallel?start:start+(move??0)
      const module=modules.decode(command,moduleStart,waitMs)
      let duration: number
      if (move !== undefined || module !== undefined) {
        duration = parallel?Math.max(move??0,module??0):(move??0)+(module??0)
      } else if (registrations.has(type)||type==='comment'||preparation==='already-ready') duration = markerMs
      else if (pause) duration = timing.pause
      else if (type==='createTimer') duration=markerMs
      else if (waitMs!==undefined) duration=waitMs
      else if (type === 'waitForDuration') duration = milliseconds(params.seconds)
      else if (mode==='annotation' || mode==='marker') duration = timing.state
      else throw Error(t('暂不支持此动作', 'Unsupported action'))
      if (!Number.isFinite(duration) || !Number.isSafeInteger(Math.round(start + duration))) {
        throw Error(t('时长不可用','Invalid duration'))
      }
      // Keep the same addition order as the module track so that its
      // end pose and the next cue meet at the exact same millisecond.
      const fluid=fluidTime(command)
      const end=Math.max(start+(duration>0?0:markerMs),
        !parallel && module!==undefined ? moduleStart+module : start+duration)
      if(end<=start)throw Error(t('时间精度不足','Interval below clock resolution'))
      if(action) {
        for(const s of action.segments)if(s.end>s.start)segments.push({...s,start:start+s.start,end:start+s.end})
        for(const e of action.events)events.push({...e,at:start+e.at})
      }
      if(fluid){
        // Reuse the exact motion boundary. Subtracting the stroke duration
        // from the summed path can round to the other side of a seek point.
        const first=segments.find(s=>s.kind===fluid.caption.kind||s.kind==='trackingDelay'||s.kind==='tracking')
        if(!first)throw Error(t('缺少动作分段','Missing stroke segment'))
        stroke={start:first.start,end,estimated:fluid.estimated}
      }
      if(module!==undefined&&module>0&&!parallel) {
        const name=caption('module',modules.summary(moduleStart) || (type==='setRailLights'?'轨道灯':'状态灯'),
          modules.summary(moduleStart,true)|| (type==='setRailLights'?'Rail lights':'Status light'))
        segments.push({...name,start:moduleStart,end:moduleStart+module})
        events.push({...name,at:moduleStart})
      }
      const wait=type==='waitForTasks'||type==='waitForDuration'
      const endpoint=mode==='endpoint'
      origin=endpoint?'endpoint':type==='waitForDuration'?'recorded':segments.length||barrier?'estimated':'state'
      cost=deviceCost(command,deviceMs,duration,stroke,barrier,preparation,segments,modules.visualOnly(moduleStart))
      if(!Number.isSafeInteger(Math.round(cost.end)))throw Error(t('时长不可用','Invalid duration'))
      if(opening && (move || module || wait || pause)){
        events.unshift({...caption('ready','准备完成','Ready'),at:start})
        opening=false
      }
      if(mode==='marker'){
        // Results document a service event, not a trajectory. Keep the last
        // scene frame, without changing calibration, inventory or attachment.
        const title=caption('record','仅事件，无轨迹 · '+type,'Event only, no path · '+type)
        events.push({...title,at:start})
        segments.push({...title,start,end})
      }else if(wait||(pause&&type!=='moveLabware')||type==='comment'){
        const title=pause?caption('pause','等待继续','Resume required'):wait?caption('wait','等待','Wait'):caption('comment',String(params.message||'说明'),String(params.message||'Comment'))
        events.push({...title,at:start})
        segments.push({...title,start,end})
      }
      deviceMs=cost.end
      time=end
    } catch (e) {
      undoMotion()
      undoModule()
      events.length=segments.length=0
      const detail = e instanceof Error ? e.message : String(e)
      issue = issuePrefix(command)+detail
    }
    cues.push({ command, start, end: time, pause:pause&&!issue, issue, segments, events, timing:origin,
      ...(!issue && {stroke,cost,wait:barrier,preparation}) })
    if (issue) break
  }
  if (cues[0].issue) throw Error(cues[0].issue)
  annotateLiquids(cues,liquids,layout,motion)
  return { title, layout, motion, modules, ...recordedSpace(layout,motion), cues, liquids, liquidAt:liquidSampler(cues,liquids),
    ...conclude(lifecycle,cues,time,deviceMs,motion),count:commands.length }
}

export type Recording = ReturnType<typeof makeRecording>
