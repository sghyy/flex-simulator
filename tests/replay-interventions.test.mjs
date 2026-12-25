import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PlaybackClock} from '../src/flex/playback/clock.ts'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {replayQuery} from '../src/flex/playback/query.ts'
import {interventionReader} from '../src/flex/playback/interventions.ts'
import {interventionKind} from '../src/flex/playback/semantics.ts'

const cmd=(commandType,params={},result={})=>({commandType,params,result,status:'succeeded'})
const note=cmd('comment',{message:'Recorded display'})
const wait=cmd('waitForDuration',{seconds:1800,message:'Wait'})
const pause=cmd('waitForResume',{message:'Confirm'})

test('timed waits retain the original duration at each playback speed and skip to the very next gate',()=>{
  const movie=makeRecording({commands:[wait,pause,pause,note]})
  for(const rate of [.25,.5,1,2,4,8]){
    const clock=new PlaybackClock(movie)
    const query=replayQuery(movie,()=>clock.time)
    assert.deepEqual(query.getCurrentAction().delay,{seconds:1800,message:'Wait'})
    clock.setSpeed(rate)
    clock.play()
    clock.tick(100)
    clock.tick(1100)
    assert.equal(clock.time,1000*rate)
    assert.ok(clock.skipWait())
    assert.equal(clock.time,1800000)
    assert.equal(clock.index,1)
    assert.ok(!clock.playing&&!clock.canSkipWait&&!clock.skipWait())
    assert.equal(clock.speed,rate)
    clock.play()
    clock.tick(2000)
    clock.tick(1e8)
    assert.equal(clock.index,2)
    assert.ok(!clock.playing)
  }
})

test('skip acts on a single forward wait and respects pause, end, and malformed successors',()=>{
  const movie=makeRecording({commands:[wait,wait,note,wait]})
  const clock=new PlaybackClock(movie)
  clock.seek(900)
  clock.setReverse(true)
  assert.equal(clock.skipWait(),false)
  clock.setReverse(false)
  assert.ok(clock.skipWait())
  assert.equal(clock.index,1)
  assert.ok(!clock.playing)
  clock.play()
  assert.ok(clock.skipWait())
  assert.equal(clock.index,2)
  assert.ok(clock.playing&&!clock.skipWait())
  clock.seek(movie.cues[3].start)
  assert.ok(clock.skipWait())
  assert.ok(clock.ended&&!clock.playing)
  const broken=new PlaybackClock(makeRecording({commands:[wait,cmd('unrecordedAction')]}))
  broken.play()
  assert.ok(broken.skipWait())
  assert.ok(broken.cue.issue&&!broken.playing)
})

test('observer time resets between confirmations, optional message is never a state key',()=>{
  const movie=makeRecording({commands:[note,pause,pause,note]})
  const read=interventionReader(movie)
  const [,a,b]=movie.cues
  assert.deepEqual(read(a,100),{step:2,kind:'pause',message:'Confirm',waitedMs:0})
  assert.equal(read(a,5300).waitedMs,5200)
  assert.equal(read(b,5301).waitedMs,0)
  assert.equal(read(undefined,5400),undefined)
  assert.equal(read(a,6100).waitedMs,0)
  for(const strategy of ['manualMoveWithoutPause','usingGripper']){
    assert.equal(interventionKind(cmd('moveLabware',{strategy,newLocation:'offDeck'})),undefined)
  }
  assert.equal(interventionKind(cmd('moveLabware',{strategy:'manualMoveWithPause',newLocation:'offDeck'})),'move')
  assert.equal(interventionKind(cmd('pause')),'pause')
})

test('stacker prompts show prior inventory on the correct tower until confirmation',()=>{
  const id='s',params={moduleId:id,strategy:'manualWithPause'}
  const movie=makeRecording({commands:[
    cmd('loadModule',{location:{slotName:'A4'},model:'flexStackerModuleV1'},{moduleId:id}),
    cmd('flexStacker/setStoredLabware',{moduleId:id},{count:2,primaryLabwareDefinition:{metadata:{displayName:'Example'}}}),
    cmd('flexStacker/fill',{...params,count:5},{count:3}),
    cmd('flexStacker/empty',{...params,count:1},{count:1}), note
  ]})
  const read=interventionReader(movie)
  const count=cue=>movie.modules.sample(cue.start).modules.get(id)?.count
  const [,,fill,empty,after]=movie.cues
  assert.equal(movie.cues.at(-1).issue,undefined)
  assert.ok(fill.pause&&empty.pause)
  assert.equal(count(fill),2)
  assert.equal(count(empty),3)
  assert.equal(count(after),1)
  const a=read(fill,0),b=read(empty,10)
  assert.deepEqual([a.kind,a.slot,a.count,a.name],['fill','A4',1,'Example'])
  assert.deepEqual([b.kind,b.slot,b.count],['empty','A4',2])
  for(const kind of ['fill','empty'])
    assert.equal(interventionKind(cmd('flexStacker/'+kind,{moduleId:id,strategy:'logical'})),undefined)
})

test('a stacker result can identify moved items even without an earlier stock count',()=>{
  const params={moduleId:'s',strategy:'manualWithPause',count:42}
  const movie=makeRecording({commands:[
    cmd('loadModule',{location:{slotName:'B4'},model:'flexStackerModuleV1'},{moduleId:'s'}),
    cmd('flexStacker/empty',params,{count:0,removedLabware:[{primaryLabwareId:'one'}]}),
    cmd('flexStacker/fill',params,{count:2,addedLabware:[{primaryLabwareId:'one'},{primaryLabwareId:'two'}]})
  ]})
  const read=interventionReader(movie)
  assert.equal(read(movie.cues[1],10).count,1)
  assert.equal(read(movie.cues[2],20).count,2)
})

test('repeated short delays keep the view until a protocol pause',()=>{
  const waits=Array.from({length:20},(_,i)=>cmd('waitForDuration',{seconds:1+i%2}))
  const clock=new PlaybackClock(makeRecording({commands:[...waits,cmd('pause'),note]}))
  clock.play()
  for(let ms=0;ms<30000;ms+=250){
    clock.tick(ms)
    assert.equal(clock.prompt,undefined)
    assert.ok(clock.canSkipWait)
  }
  clock.tick(30000)
  assert.equal(clock.prompt,'confirm')
  assert.equal(clock.playing,false)
})

test('only a forward confirmation requests the LCD, even when a long wait is paused or skipped',()=>{
  const movie=makeRecording({commands:[note,wait,pause,note,cmd('waitForDuration',{seconds:0})]})
  const clock=new PlaybackClock(movie)
  assert.equal(clock.prompt,undefined)
  clock.seek(movie.cues[1].start+100)
  assert.ok(clock.canSkipWait)
  assert.equal(clock.prompt,undefined)
  clock.play()
  assert.equal(clock.prompt,undefined)
  clock.setReverse(true)
  assert.equal(clock.prompt,undefined)
  clock.setReverse(false)
  clock.skipWait()
  assert.equal(clock.prompt,'confirm')
  clock.play()
  assert.equal(clock.prompt,undefined)
  clock.pause()
  clock.seek(movie.cues[2].start+1)
  assert.equal(clock.prompt,undefined)
  clock.seek(movie.cues[4].start)
  assert.equal(clock.prompt,undefined)
  clock.seek(movie.duration)
  assert.equal(clock.prompt,undefined)
})
