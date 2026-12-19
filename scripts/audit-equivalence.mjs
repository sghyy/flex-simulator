// Compare previously analyzed display recordings across revisions. No device or renderer.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve,dirname} from 'node:path'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {navigationIndex} from '../src/flex/timeline/navigation.ts'
import {replayReport} from '../src/flex/playback/report.ts'

const {values:{manifest,out,against}}=parseArgs({options:{
  manifest:{type:'string'},out:{type:'string'},against:{type:'string'}
}})
if(!manifest||!out)throw Error('Provide --manifest file --out file [--against baseline]')
const sha=data=>createHash('sha256').update(data).digest('hex')
const json=(value,aliases)=>JSON.stringify(value,(_,v)=>v instanceof Map?[...v]:v instanceof Set?[...v]:
  typeof v==='string'&&aliases?.has(v)?aliases.get(v):v)
const read=x=>JSON.parse(readFileSync(x,'utf8').replace(/^\uFEFF/,''))
const rows=[]
for(const source of read(manifest).cases){
  const raw=readFileSync(resolve(dirname(manifest),source.file))
  assert.equal(sha(raw),source.sha256)
  const m=makeRecording(JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,'')))
  // Generated mesh UUIDs differ per import. Keep identity by its original file ID.
  const aliases=new Map([...m.layout.wares].map(([id,w])=>[w.instance,id]))
  assert.equal(aliases.size,m.layout.wares.size)
  const times=new Set([0,m.duration])
  const interval=(a,b)=>{times.add(a);times.add((a+b)/2);times.add(b)}
  const timeline=m.cues.map(({command,start,end,segments,events,pause,timing,stroke,issue})=>{
    interval(start,end)
    for(const s of segments??[])interval(s.start,s.end)
    for(const e of events??[])times.add(e.at)
    if(stroke)interval(stroke.start,stroke.end)
    return [command.index,command.id,command.commandType,start,end,pause,timing,stroke,issue,segments,events]
  })
  const states=createHash('sha256')
  for(const ms of [...times].sort((a,b)=>a-b)){
    const frame=m.motion.sample(ms)
    const positions=[...frame.objects].map(([id,p])=>[id,p.parentId,p.slot,p.position,p.offDeck,p.offsetId,p.held])
    states.update(json([ms,{...frame,objects:positions},m.modules.sample(ms),m.liquidAt(ms)],aliases)+'\n')
  }
  const report=replayReport(m,navigationIndex(m))
  rows.push({name:source.name,sha256:source.sha256,steps:m.count,played:report.playable,duration:m.duration,
    times:times.size,states:states.digest('hex'),timeline:sha(json(timeline)),report:sha(json(report))})
}
writeFileSync(out,JSON.stringify(rows,null,2)+'\n')
if(against)assert.deepEqual(rows,read(against))
console.log({files:rows.length,samples:rows.reduce((n,r)=>n+r.times,0),matched:!!against})
