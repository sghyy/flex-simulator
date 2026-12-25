import baseline from '../baseline.json' with {type:'json'}
import {routeOf} from './catalogue.ts'
import type {Recording} from './timeline.ts'
import type {navigationIndex} from '../timeline/navigation.ts'

/** Summarize compiled entries on demand. No raw parameters, result payloads or
 * uncompiled suffix, and no sampling or movement of the playback clock. */
export function replayReport(movie:Recording, index:ReturnType<typeof navigationIndex>) {
  const timing={estimated:0,recorded:0,state:0,endpoint:0}
  const counts=new Map<string,number>()
  let pauses=0, markers=0, playable=0
  const liquids={definitions:movie.liquids?.definitions?.size??0,strokes:0,strokeMs:0,estimatedDurations:0}
  const last=movie.cues.at(-1)
  const stop=last?.issue ? {
    step:last.command.index+1, id:last.command.id, type:last.command.commandType,
    atMs:last.start, issue:last.issue,
  } : undefined
  for(const cue of movie.cues) {
    if(cue.issue)break
    const key=cue.command.commandType
    counts.set(key,(counts.get(key)??0)+1)
    timing[cue.timing??'state']++
    if(cue.pause)pauses++
    if(cue.stroke){
      liquids.strokes++
      liquids.strokeMs+=cue.stroke.end-cue.stroke.start
      if(cue.stroke.estimated)liquids.estimatedDurations++
    }
    if(routeOf(key)==='marker')markers++
    playable++
  }
  const differences=index.differences.map(row=>({
    step:row.source+1, id:movie.cues[row.source].command.id, atMs:row.at,
    phase:row.kind, details:row.differences!,
  }))
  const geometry=[]
  for(const ware of movie.layout.wares.values()){
    if(!ware.profile || ware.part || ware.anchorOnly)continue
    geometry.push({id:ware.id,name:ware.name,openings:ware.profile.holes.length,notes:ware.profile.notes})
  }
  return {
    format:'flex-replay-report/1',robotSoftware:baseline.robotSoftwareVersion,sourceCommit:baseline.sourceCommit,
    title:movie.title, durationMs:movie.duration,estimate:movie.estimate,finish:movie.finish,steps:movie.count,playable,
    unvisited:movie.count-playable-Number(!!stop),stop,pauses,markers,timing,liquids,
    types:[...counts].map(([type,count])=>({type,mode:routeOf(type),count})),
    segments:index.segments.length,events:index.events.length,differences,
    differenceItems:differences.reduce((n,d)=>n+d.details.length,0),geometry,
    geometryNotes:geometry.reduce((n,w)=>n+w.notes.length,0),
  }
}
export type ReplayReport=ReturnType<typeof replayReport>
