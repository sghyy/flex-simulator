// Independent before/after inventory for an existing local analysis. Never edit the input.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {makeRecording} from '../src/flex/playback/timeline.ts'
const raw=readFileSync(process.argv[2])
const movie=makeRecording(JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,'')))
const transfers=[],boundaries=new Set(),jumps=[]
for(const cue of movie.cues){
  if(cue.issue)break
  const {index,params:p,commandType}=cue.command
  for(const ms of [cue.start,cue.end,...cue.segments.flatMap(s=>[s.start,s.end]),...cue.events.map(e=>e.at)])boundaries.add(ms)
  if(commandType!=='moveLabware')continue
  const state=ms=>movie.motion.sample(ms).objects.get(p.labwareId)
  const location=x=>x.offDeck?'offDeck':x.slot??x.parentId
  const path=cue.segments.map(s=>state((s.start+s.end)/2))
  transfers.push({step:index+1,strategy:p.strategy,at:cue.start,duration:cue.end-cue.start,
    pause:cue.pause,from:location(state(cue.start)),to:location(state(cue.end)),
    held:path.some(p=>p.held),segments:cue.segments.map(s=>s.kind)})
}
const delta=.001
for(const ms of boundaries){
  const before=movie.motion.sample(Math.max(0,ms-delta))
  const after=movie.motion.sample(ms+delta)
  for(const [id,a] of before.objects){
    const b=after.objects.get(id)
    if(!b||a.offDeck||b.offDeck)continue
    const distance=Math.hypot(...a.position.map((p,i)=>p-b.position[i]))
    if(distance>.1)jumps.push({ms,id,distance,step:movie.cues.find(c=>c.start<ms&&ms<=c.end)?.command.index+1,
      opacity:[before.handoff?.opacity,after.handoff?.opacity]})
  }
}
console.log(JSON.stringify({sha256:createHash('sha256').update(raw).digest('hex'),
  steps:movie.count,boundaries:boundaries.size,transfers,jumps},null,2))
