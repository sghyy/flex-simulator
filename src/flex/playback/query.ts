import {elapsedInCue} from './estimate.ts'
import {lastAt,navigationIndex,type Entry} from '../timeline/navigation.ts'
import {commandMessage,describeCommand,recordedDelay} from './semantics.ts'
import {routeOf} from './catalogue.ts'
import type {Recording} from './timeline.ts'
import type {Side} from '../motion/tips.ts'

const start=(e:Entry)=>e.at
function snapshot(e:Entry) {
  return Object.freeze({step:e.source+1,kind:e.kind,label:e.label,en:e.en,
    startMs:e.at,endMs:e.end,priority:e.priority,
    differences:Object.freeze((e.differences??[]).map(d=>Object.freeze({...d})))})
}

/** Read-only view of one recording. Nothing here owns time or advances it.
 * All times are absolute milliseconds in that recording, steps are one-based. */
export function replayQuery(movie:Recording,now:()=>number,index=navigationIndex(movie)){
  const {duration,cues}=movie
  const limit=(ms:number)=>Number.isFinite(ms)?Math.min(duration,Math.max(0,ms)):0
  const stepAt=(ms:number)=>Math.max(0,lastAt(index.commands,limit(ms),start))
  const carrierIds=new Map(Array.from(movie.layout.wares,([id,w])=>[w.instance,id]))
  // Static hardware only. A recording may preload future wares into the assembly.
  // Exposing that projection table would make unarrived objects appear present.
  const hardware=new Map(Object.entries(movie.layout.assembly??{}).flatMap(([slot,item])=>
    item&&!carrierIds.has(item.id)?[[slot,item.part] as const]:[]))
  function actionAt(i:number){
    const cue=cues[i],row=index.commands[i],c=cue.command
    const {ids,gripper,well,via,conditional,actor}=describeCommand(c)
    const operator=gripper?movie.hardwareId('extension'):actor
    if(operator&&!ids.includes(operator))ids.push(operator)
    const manual=cue.events?.find(e=>e.kind==='manual')
    return Object.freeze({
      step:i+1,id:c.id,kind:row.kind,route:routeOf(row.kind),label:row.label,en:row.en,
      subject:ids[0] as string|undefined,actor:operator,objects:Object.freeze(ids),well,via,
      startMs:cue.start,endMs:cue.end,issue:cue.issue,pause:cue.pause,conditional,timing:cue.timing,
      cost:cue.cost&&Object.freeze({...cue.cost}),preparation:cue.preparation,
      message:commandMessage(c),delay:recordedDelay(c),stroke:cue.stroke&&Object.freeze({...cue.stroke}),
      handoff:manual&&Object.freeze({label:manual.label,en:manual.en}),
    })
  }
  // Cache only one action. Scrubbing long files must not grow another timeline.
  let cached:ReturnType<typeof actionAt>|undefined
  function getCurrentAction(ms=now()){
    const i=stepAt(ms)
    return cached?.step===i+1?cached:(cached=actionAt(i))
  }
  function getCurrentPhase(ms=now()){
    const entry=index.active(limit(ms))
    return entry&&snapshot(entry)
  }
  const {events}=index
  function getUpcomingEvents(count=3,ms=now()){
    const pos=lastAt(events,limit(ms),start)+1
    return Object.freeze(events.slice(pos,pos+Math.max(0,Math.trunc(count))).map(snapshot))
  }
  function eventsBetween(fromMs:number,toMs:number){
    const from=lastAt(events,fromMs,start)+1,end=lastAt(events,toMs,start)+1
    return Object.freeze(events.slice(from,end).map(snapshot))
  }
  // Intervals may overlap a later command, so checking its own events is insufficient.
  const ends:number[]=[]
  for(const row of index.differences){
    let end=ends.at(-1)??0
    for(const d of row.differences??[])end=Math.max(end,d.untilMs??cues[row.source].end)
    ends.push(end)
  }
  function getDiagnostics(ms=now()){
    const at=limit(ms)
    const rows=index.differences.slice(lastAt(ends,at,v=>v)+1,lastAt(index.differences,at,start)+1)
    return Object.freeze(rows.flatMap(e=>(e.differences??[]).filter(d=>at<(d.untilMs??cues[e.source].end))
      .map(d=>Object.freeze({...d,step:e.source+1,startMs:e.at}))))
  }
  function deviceTimeAt(ms=now()){
    const at=limit(ms)
    const {finish,estimate}=movie
    if(at>=duration)return estimate.duration
    if(finish&&at>=finish.start)return estimate.commandMs+(at-finish.start)
    const cue=cues[stepAt(at)]
    return cue?.cost?elapsedInCue(cue,at):estimate.commandMs
  }
  function getCurrentState(ms=now()){
    const timeMs=limit(ms)
    const {pose,jawWidthMm,ejector}=movie.motion.sample(timeMs)
    const {railLights,statusBar}=movie.modules.sample(timeMs)
    return Object.freeze({timeMs,pose:Object.freeze({...pose}),jawWidthMm,ejector:Object.freeze({...ejector}),railLights,statusBar})
  }
  function getModule(id:string,ms=now()){
    const p=movie.modules.sample(limit(ms)).modules.get(id)
    return p&&Object.freeze({...p,identify:p.identify&&Object.freeze({...p.identify}),
      carrier:p.carrier&&carrierIds.get(p.carrier)})
  }
  function getLiquid(id:string,well:string,ms=now()){
    const m=movie.liquidAt(limit(ms)).wells.get(id)?.get(well)
    return m&&Object.freeze({...m,components:Object.freeze({...m.components})})
  }
  function getTipLayers(side:Side,mouth:string,ms=now()){
    const layers=movie.liquidAt(limit(ms)).tips[side]?.get(mouth)
    return layers&&Object.freeze(layers.map(l=>l.kind==='liquid'?
      Object.freeze({...l,components:Object.freeze({...l.components})}):Object.freeze({...l})))
  }
  return Object.freeze({title:movie.title,durationMs:duration,estimate:movie.estimate,totalSteps:movie.count,recordedSteps:cues.length,
    approximated:movie.layout.approximated.length,
    moduleIds:Object.freeze([...movie.layout.modules?.keys()??[]]),
    getHardwareId:movie.hardwareId,
    getHardwarePart:(slot:string)=>hardware.get(slot),
    getAction:(step:number)=>Number.isInteger(step)&&step>=1&&step<=cues.length?actionAt(step-1):undefined,
    deviceTimeAt,getCurrentAction,getCurrentPhase,getCurrentState,getUpcomingEvents,eventsBetween,getDiagnostics,
    getActiveObjects:(ms=now())=>getCurrentAction(ms).objects,
    spaceAt:(ms=now())=>movie.spaceAt(limit(ms)),getModule,getLiquid,getTipLayers,
    moduleSummary:(english=false,ms=now())=>movie.modules.summary(limit(ms),english)})
}
export type ReplayQuery=ReturnType<typeof replayQuery>
