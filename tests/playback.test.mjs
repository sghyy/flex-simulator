import assert from 'node:assert/strict'
import test from 'node:test'
import {makeRecording, readRecording} from '../src/flex/playback/timeline.ts'
import {PlaybackClock} from '../src/flex/playback/clock.ts'
import records from './reference/analyses.json' with {type:'json'}

const fixture=name=>structuredClone(records.cases.find(c=>c.name===name).analysis)
const event=(commandType,params={})=>({commandType,params,result:{},status:'succeeded'})

test('only a single completed Flex analysis is needed for each supported envelope',()=>{
  const native=fixture('lid')
  const before=structuredClone(native)
  const a=makeRecording(native)
  assert.ok(a.duration>0)
  for(const source of [{data:native},{analysis:native}]) {
    const b=makeRecording(source)
    assert.deepEqual(b.cues,a.cues)
    assert.deepEqual(b.modules.sample(b.duration),a.modules.sample(a.duration))
  }
  assert.deepEqual(native,before)
  for(const bad of [null,{},[],{commands:[]},{commands:[{commandType:'home',params:{}}]},fixture('rejected'),
    {...native,robotType:'OT-2 Standard'}]) assert.throws(()=>readRecording(bad))
})

test('unsupported or failed cue stops at its boundary without applying later effects',()=>{
  const source=fixture('lid')
  const original=makeRecording(source)
  for(const command of [event('unknownMotion'),{...event('home'),status:'failed'}]) {
    const movie=makeRecording({...source,commands:[...source.commands,command,event('home')]})
    assert.equal(movie.count,source.commands.length+2)
    assert.equal(movie.cues.length,movie.count-1)
    assert.equal(movie.duration,original.duration)
    const clock=new PlaybackClock(movie)
    clock.play()
    clock.tick(0)
    clock.tick(1e6)
    assert.equal(clock.time,original.duration)
    assert.match(clock.cue.issue,new RegExp(command.commandType))
    assert.equal(clock.playing,false)
    assert.deepEqual(movie.modules.sample(clock.time),original.modules.sample(clock.time))
    clock.step(-1)
    assert.equal(clock.cue.issue,undefined)
  }
  assert.throws(()=>makeRecording({commands:[event('unknownMotion')]}),/unknownMotion/)
})

test('a long frame cannot skip a recorded pause, resuming does not immediately pause twice',()=>{
  const movie=makeRecording(fixture('pause'))
  const clock=new PlaybackClock(movie)
  clock.play()
  clock.tick(1)
  clock.tick(100001)
  assert.equal(clock.playing,false)
  assert.equal(clock.cue.command.commandType,'waitForResume')
  clock.play()
  clock.tick(100002)
  clock.tick(200001)
  assert.ok(clock.ended)
  clock.play()
  assert.equal(clock.time,0)
  clock.seek(movie.duration-1)
  clock.tick(300000)
  assert.equal(clock.time,movie.duration-1)
  clock.tick(300001)
  assert.ok(clock.ended)
})

test('concurrent timer markers overlap and changing rate resets the wall-clock anchor',()=>{
  const movie=makeRecording(fixture('timer'))
  assert.equal(movie.duration-movie.cues[2].start,500)
  const clock=new PlaybackClock(movie)
  clock.play()
  clock.tick(200)
  clock.tick(210)
  assert.equal(clock.time,10)
  clock.setSpeed(4)
  clock.tick(800)
  clock.tick(830)
  assert.equal(clock.time,130)
  clock.setSpeed(-1)
  clock.seek(NaN)
  assert.equal(clock.time,130)
  assert.equal(clock.speed,4)
  clock.seek(-100)
  clock.step(-1)
  assert.equal(clock.time,0)
  assert.equal(clock.playing,false)
  clock.step(1)
  assert.equal(clock.time,movie.cues[1].start)
  clock.seek(Infinity)
  assert.equal(clock.time,movie.cues[1].start)
  clock.seek(5000)
  assert.equal(clock.time,movie.duration)
})

test('scrubbing and continuous playback have the same sampled scene at cue boundaries',()=>{
  for(const name of ['lid','display','pair','stacker','wares','covered']){
    const a=makeRecording(fixture(name))
    assert.equal(a.cues.at(-1).issue,undefined,name)
    const clock=new PlaybackClock(a)
    const sample=()=>[clock.index,a.modules.sample(clock.time),a.motion.sample(clock.time)]
    clock.play()
    clock.tick(0)
    const frames=a.cues.flatMap(c=>[c.start,(c.start+c.end)/2,c.end]).map(ms=>{
      clock.tick(ms)
      return [ms,sample()]
    })
    for(const [ms,frame] of frames.reverse()){
      clock.seek(ms)
      assert.deepEqual(sample(),frame,name+' at '+ms)
    }
  }
})
