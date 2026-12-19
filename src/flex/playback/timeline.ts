import { Devices } from '../runtime/devices.ts'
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
import { structuralIssue } from './continuity.ts'

const record = (x: unknown): x is Record<string, any> =>
  !!x && typeof x === 'object' && !Array.isArray(x)

export function readRecording(source: unknown, filename = '') {
  const raw = record(source) ? source : {}
  const data = [raw, raw.data, raw.analysis].find(d => record(d) && Array.isArray(d.commands))
  if (!data || !data.commands.length) {
    throw Error(t('请选择包含完整 commands 的官方分析 JSON', 'Select a full analysis JSON with commands'))
  }
  if (!data.commands.some((c: any) => record(c) && ('result' in c || 'status' in c))) {
    throw Error(t('需要已分析的记录，文件中只有命令请求', 'Expected analyzed steps, found only requests'))
  }
  if (data.robotType && !['OT-3 Standard', 'Flex', 'OT-3'].includes(data.robotType)) {
    throw Error(t('此分析不适用于 Flex', 'This recording is not for Flex'))
  }
  if (data.result && data.result !== 'ok' && data.result !== 'succeeded' && data.result !== 'completed') {
    throw Error(t('官方分析未成功，无法回放', 'The analysis did not succeed'))
  }
  const commands: AnalysisCommand[] = data.commands.map((c: any, index: number) => ({
    index,
    id: String(c?.id ?? index),
    commandType: String(c?.commandType ?? ''),
    status: String(c?.status ?? ''),
    params: c?.params ?? {},
    result: c?.result ?? {},
    error: c?.error,
    key: c?.key,
  }))
  const title = String(data.metadata?.protocolName || data.files?.[0]?.name || filename || 'Flex')
  return { data, commands, title }
}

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

function milliseconds(n:unknown) {
  if(typeof n!=='number'||!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*1000)))
    throw Error(t('时长不可用','Invalid duration'))
  return n*1000
}

function blockingReason(c:AnalysisCommand) {
  if(c.error || (c.status && c.status!=='succeeded')) return t('命令未成功','Command did not succeed')
  const mode=routeOf(c.commandType)
  if(mode==='otherRobot')return t('此模块不属于 Flex','This module is not for Flex')
  if(!mode || mode==='unsupported')return t('暂不支持此动作','Unsupported action')
}

/**
 * Off-line presentation only. The file supplies the order and outcomes. Each track
 * writes absolute visual keys once; neither sampling nor seeking submits a device command.
 */
export function makeRecording(source: unknown, filename?: string) {
  const recording = readRecording(source, filename)
  const {data,commands}=recording
  let limit=commands.length, reason:string|undefined
  const declared=new Set<string>()
  for(const c of commands){
    reason=blockingReason(c)??structuralIssue(c,data.commands[c.index],declared)
    if(reason){limit=c.index;break}
  }
  // A failing declaration, module or path may shorten the prefix. Rebuild
  // *both* the layout and inferred volumes without any unreachable future.
  for(;;){
    if(!limit)throw Error('#1 · '+(commands[0].commandType||'?')+' · '+reason)
    let layout:ReturnType<typeof buildLayout>
    try{
      layout=buildLayout(commands.slice(0,limit),data)
    }catch(error){
      // Only damaged files pay for isolating the failing opening declaration.
      // A broken file-level hardware summary has no playable command prefix.
      buildLayout([],data)
      let good=0,bad=limit,problem=error
      while(bad-good>1){
        const mid=Math.floor((good+bad)/2)
        try{buildLayout(commands.slice(0,mid),data);good=mid}
        catch(e){bad=mid;problem=e}
      }
      reason=problem instanceof Error?problem.message:String(problem)
      limit=good
      continue
    }
    if(layout.issues.size){
      limit=Math.min(...layout.issues.keys())
      reason=layout.issues.get(limit)
      continue
    }
    const movie=compile(recording,layout,limit,reason)
    const last=movie.cues.at(-1)!
    if(!last.issue||last.command.index===limit)return movie
    limit=last.command.index
    reason=last.issue.slice(issuePrefix(last.command).length)
  }
}

const issuePrefix=(c:AnalysisCommand)=>'#'+(c.index+1)+' · '+(c.commandType||'?')+' · '

function compile({data,commands,title}:ReturnType<typeof readRecording>,layout:ReturnType<typeof buildLayout>,limit:number,reason?:string) {
  const liquids=createLiquidTrack(commands.slice(0,limit),layout,data.liquids)
  const motion = createMotionTrack(layout,liquids)
  const modules = createModuleTrack(layout)
  const cues: Cue[] = []
  const timers = new Map<string, number>()
  let time = 0
  let opening=true
  for (const command of commands) {
    const { commandType: type, params, result } = command
    const start = time
    if(command.index===limit){
      cues.push({command,start,end:start,pause:false,issue:issuePrefix(command)+reason,segments:[],events:[],timing:'state'})
      break
    }
    let issue: string | undefined
    const segments:Segment[]=[],events:MotionEvent[]=[]
    let origin:Cue['timing']='state'
    let stroke:Cue['stroke']
    const undoMotion=motion.checkpoint(),undoModule=modules.checkpoint(command)
    const pause = type === 'waitForResume' || type === 'pause' ||
      (type==='moveLabware' && params.strategy==='manualMoveWithPause')
    try {
      const mode=routeOf(type)
      const move = motion.decode(command, start)
      const action=motion.clip()
      const parallel=type==='flexStacker/store'||type==='flexStacker/retrieve'
      const moduleStart=parallel?start:start+(move??0)
      const module=modules.decode(command,moduleStart)
      let duration: number
      if (move !== undefined || module !== undefined) {
        duration = parallel?Math.max(move??0,module??0):(move??0)+(module??0)
      } else if (registrations.has(type)) duration = timing.register
      else if (pause) duration = timing.pause
      else if (type === 'createTimer') {
        timers.set(result.task_id, start + milliseconds(result.time ?? params.time))
        duration = timing.minimum
      } else if (type === 'waitForTasks') {
        duration = 0
        for (const id of params.task_ids ?? []) duration = Math.max(duration, (timers.get(id) ?? start) - start)
      } else if (type === 'waitForDuration') duration = milliseconds(params.seconds)
      else if (mode==='annotation' || mode==='marker') duration = type === 'comment' ? timing.comment : timing.state
      else throw Error(t('暂不支持此动作', 'Unsupported action'))
      if (!Number.isFinite(duration) || !Number.isSafeInteger(Math.round(start + duration))) {
        throw Error(t('时长不可用','Invalid duration'))
      }
      // Keep the same addition order as the module track so that its
      // end pose and the next cue meet at the exact same millisecond.
      const fluid=fluidTime(command)
      const end=Math.max(start+(fluid ? 0 : timing.minimum),
        !parallel && module!==undefined ? moduleStart+module : start+duration)
      if(fluid)stroke={start:start+Math.max(0,duration-fluid.duration),end,estimated:fluid.estimated}
      if(action) {
        for(const s of action.segments)if(s.end>s.start)segments.push({...s,start:start+s.start,end:start+s.end})
        for(const e of action.events)events.push({...e,at:start+e.at})
      }
      if(module!==undefined&&module>0&&!parallel) {
        const name=caption('module',modules.summary(moduleStart) || (type==='setRailLights'?'轨道灯':'状态灯'),
          modules.summary(moduleStart,true)|| (type==='setRailLights'?'Rail lights':'Status light'))
        segments.push({...name,start:moduleStart,end:moduleStart+module})
        events.push({...name,at:moduleStart})
      }
      const wait=type==='waitForTasks'||type==='waitForDuration'
      const endpoint=mode==='endpoint'
      origin=endpoint?'endpoint':wait?'recorded':segments.length?'estimated':'state'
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
      time=end
    } catch (e) {
      undoMotion()
      undoModule()
      events.length=segments.length=0
      const detail = e instanceof Error ? e.message : String(e)
      issue = issuePrefix(command)+detail
    }
    cues.push({ command, start, end: time, pause:pause&&!issue, issue, segments, events, timing:origin, stroke:issue?undefined:stroke })
    if (issue) break
  }
  if (cues[0].issue) throw Error(cues[0].issue)
  annotateLiquids(cues,liquids,layout,motion)
  // The assembly may contain a GLB for an opening object. Its file ID and
  // sampled parent replace that static mesh registration in all tree queries.
  const hardware=new Devices(),aliases=new Map<string,string>()
  const meshIds=new Set(Array.from(layout.wares.values(),w=>w.instance))
  hardware.reconcile(Object.fromEntries(Object.entries(layout.assembly).filter(([,obj])=>obj&&!meshIds.has(obj.id))))
  for(const [id,slot] of [...layout.modules,...layout.pipettes]){
    const part=layout.moduleParts.get(id)
    const obj=(part==='magnetic' && hardware.blockAt(slot))||hardware.at(slot)
    if(obj)aliases.set(obj.id,id)
  }
  function instances(ms:number){
    const frame=motion.sample(ms)
    return hardware.snapshot(frame.pose,aliases,frame.objects)
  }
  return { title, layout, motion, modules, instances, cues, liquids, liquidAt:liquidSampler(cues,liquids),
    duration: time, count: commands.length }
}

export type Recording = ReturnType<typeof makeRecording>
