// Rebuild compact durations without modifying the source clips. A failed
// assertion prevents any index write. Run with --update after timing changes.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {loadBuiltin} from '../src/flex/playback/builtins.ts'
import {directory,readClip} from '../src/flex/playback/directory.ts'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {replayQuery} from '../src/flex/playback/query.ts'
import {PlaybackClock} from '../src/flex/playback/clock.ts'
import {home} from '../src/flex/motion/gantry.ts'

const rows=[]
const totals={inputs:0,played:0,finished:0,homed:0,alreadyHome:0,stopped:0,retained:0,
  pauses:0,unknown:0,implicit:0,taskWaits:0,samples:0}
for(const row of directory){
  const m=makeRecording(row.slug?await readClip(row.id):await loadBuiltin(row.id))
  const {duration,cues,estimate,finish}=m
  const last=cues.at(-1)
  totals.inputs+=m.count
  assert.equal(cues.length,row.stopStep??m.count,row.id)
  assert.equal(!!last.issue,!!row.stopStep,row.id)
  const clock=new PlaybackClock(m)
  const query=replayQuery(m,()=>clock.time)
  const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,row.id+' '+a+' vs '+b)
  near(estimate.duration+estimate.displayOnlyMs,duration)
  near(estimate.commandMs,estimate.recordedMs+estimate.modelMs)
  let device=0,at=0
  for(const [i,c] of cues.entries()){
    assert.equal(c.command.index,i)
    assert.equal(c.start,at)
    if(c.issue)break
    assert.ok(c.end>at && Number.isFinite(c.end))
    assert.equal(c.cost.start,device)
    near(query.deviceTimeAt(c.start),device)
    near(query.deviceTimeAt(c.end),c.cost.end)
    for(const s of c.segments??[]){
      if(s.kind==='fall'||s.kind==='hold'&&c.command.commandType==='pickUpTip')
        near(query.deviceTimeAt(s.start),query.deviceTimeAt(s.end))
    }
    assert.ok(c.cost.end>=device)
    if(c.command.commandType==='waitForDuration')
      assert.ok(Math.abs(c.cost.end-device-c.command.params.seconds*1000)<1e-6)
    if(c.command.commandType==='waitForTasks'){
      totals.taskWaits++
      for(const id of c.command.params.task_ids)
        assert.ok(c.wait.producers.some(n=>[cues[n].command.result.taskId,cues[n].command.result.task_id].includes(id)))
    }
    if(c.pause){
      clock.seek(cues[i-1]?.start??0)
      if(clock.time<c.start){
        clock.play();clock.tick(0);clock.tick(duration+1)
        assert.equal(clock.time,c.start)
        assert.equal(clock.playing,false)
      }
      totals.pauses++
    }
    if(c.preparation==='implicit')totals.implicit++
    if(c.cost.unknown)totals.unknown++
    totals.played++
    at=c.end
    device=c.cost.end
  }
  assert.equal(device,estimate.commandMs)
  const sample=t=>m.motion.sample(t).pose
  const before=sample(last.end)
  if(last.issue){
    assert.equal(finish,undefined)
    assert.equal(duration,last.start)
    totals.stopped++
  }else{
    assert.equal(finish.start,last.end)
    assert.equal(finish.end,duration)
    assert.deepEqual(sample(duration),home,row.id)
    if(finish.retained)totals.retained++
    if(Object.values(before).some(n=>Math.abs(n)>.001)){
      assert.ok(duration>last.end)
      totals.homed++
    }else totals.alreadyHome++
    totals.finished++
  }
  const dual=m.layout.assembly.left&&!m.layout.assembly.left.part.startsWith('head')&&m.layout.assembly.right
  if(dual)for(const c of cues){
    for(const s of [c,...c.segments]){
      for(const fraction of [0,.25,.5,.75,1]){
        const t=s.start+fraction*(s.end-s.start)
        const {left,right}=sample(t)
        assert.ok(left>=-.001||right>=-.001,row.id+' #'+(c.command.index+1)+' '+t)
        totals.samples++
      }
    }
  }
  for(const t of [duration,last.end,(last.end+duration)/2,0,duration]){
    clock.seek(t)
    assert.deepEqual(sample(clock.time),sample(t))
    if(t>=last.end)near(query.deviceTimeAt(),estimate.commandMs+(t-last.end))
  }
  rows.push({id:row.id,duration,finishMs:estimate.finishMs,deviceMs:estimate.duration,
    incomplete:estimate.unresolved,retained:finish?.retained,stop:last.issue?cues.length:undefined})
}
for(const filename of ['directory.json','recordings/index.json']){
  const file=new URL('../src/flex/playback/'+filename,import.meta.url)
  const entries=JSON.parse(readFileSync(file,'utf8'))
  for(const entry of entries){
    if(entry.durationMs==null)continue
    const ms=rows.find(row=>row.id===entry.id).duration
    const expected=filename==='directory.json'?Math.round(ms):ms
    if(process.argv.includes('--update'))entry.durationMs=expected
    else assert.equal(entry.durationMs,expected,entry.id)
  }
  if(process.argv.includes('--update'))writeFileSync(file,JSON.stringify(entries,null,2)+'\n')
}
console.log(JSON.stringify({totals,rows},null,2))
