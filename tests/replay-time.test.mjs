import test from 'node:test'
import assert from 'node:assert/strict'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {replayQuery} from '../src/flex/playback/query.ts'
import {loadBuiltin} from '../src/flex/playback/builtins.ts'
import {PlaybackClock} from '../src/flex/playback/clock.ts'

const step=(commandType,params={},result={})=>({commandType,params,result,status:'succeeded'})
const compile=(...commands)=>makeRecording({commands})
const wait=seconds=>step('waitForDuration',{seconds})
const timer=(id,time)=>step('createTimer',{time},{task_id:id})
const barrier=(...task_ids)=>step('waitForTasks',{task_ids})
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b)

test('a visible detachment or seat hold is not an observed device delay',async()=>{
  const m=makeRecording(await loadBuiltin('pierce')),q=replayQuery(m,()=>0)
  const drop=m.cues[209],pick=m.cues[210]
  for(const [c,kind] of [[drop,'fall'],[pick,'hold']]){
    const visual=c.segments.find(s=>s.kind===kind)
    assert.ok(visual)
    near(c.cost.end-c.cost.start,c.end-c.start-(visual.end-visual.start))
    assert.equal(c.cost.unknown,true)
    near(q.deviceTimeAt(visual.start),q.deviceTimeAt(visual.end))
    near(q.deviceTimeAt(c.end),c.cost.end)
  }
  near(q.deviceTimeAt(m.finish.start),m.estimate.commandMs)
  near(q.deviceTimeAt(m.finish.start+100),m.estimate.commandMs+100)
  near(q.deviceTimeAt(m.duration),m.estimate.duration)
})

test('repeated joint requests and background submissions do not pay down a timer',()=>{
  const load=step('loadModule',{model:'thermocyclerModuleV2',location:{slotName:'B1'}},{moduleId:'tc'})
  const open=step('thermocycler/openLid',{moduleId:'tc'})
  const target=step('thermocycler/setTargetBlockTemperature',{moduleId:'tc',celsius:20})
  const m=compile(load,open,timer('t',2),open,target,barrier('t'))
  assert.equal(m.cues[3].cost.end,m.cues[3].cost.start)
  assert.equal(m.cues[4].end-m.cues[4].start,1)
  near(m.cues[5].wait.ms,2000)
  assert.ok(m.cues[1].cost.end>m.cues[1].cost.start)
})

test('a pause makes only the outstanding part of an earlier timer uncertain',()=>{
  const m=compile(timer('old',9),wait(2),step('pause'),timer('new',3),barrier('old','new'),barrier('old'))
  const result=m.cues[4].wait
  assert.equal(result.unknown,true)
  assert.deepEqual(result.pauseOverlap,['old'])
  assert.equal(result.ms,7000)
  assert.equal(result.minMs,3000)
  assert.equal(m.cues[5].wait.ms,0)
  assert.equal(m.estimate.complete,false)
  const done=compile(timer('t',1),wait(2),step('pause'),barrier('t'))
  assert.equal(done.cues[3].wait.unknown,false)
})

test('zero-duration markers, positive sub-millisecond waits and failure boundaries stay distinct',()=>{
  const m=compile(step('comment'),wait(0),wait(.00025),step('custom'))
  const q=replayQuery(m,()=>m.duration)
  near(q.deviceTimeAt(m.cues[2].start),0)
  near(q.deviceTimeAt(m.cues[2].start+.125),.125)
  near(q.deviceTimeAt(),.25)
  assert.equal(m.finish,undefined)
})

test('a resolved timer can be skipped without crossing a pause or loop limit',()=>{
  const m=compile(timer('a',12),barrier('a'),step('pause'),wait(6))
  const clock=new PlaybackClock(m)
  clock.seek(m.cues[1].start)
  assert.equal(clock.prompt,undefined)
  clock.setLoop(clock.time,5000)
  assert.ok(clock.skipWait())
  assert.equal(clock.time,5000)
  assert.ok(clock.loop)
  clock.setLoop()
  assert.ok(clock.skipWait())
  assert.equal(clock.time,m.cues[2].start)
  assert.equal(clock.playing,false)
  assert.equal(clock.prompt,'confirm')
  const unknown=compile(barrier('lost'))
  assert.equal(new PlaybackClock(unknown).canSkipWait,false)
})

test('no precision is silently lost when a small interval follows a huge timestamp',()=>{
  const m=compile(wait(8e12),wait(.0001))
  assert.ok(m.cues.at(-1).issue)
  assert.equal(m.finish,undefined)
})
