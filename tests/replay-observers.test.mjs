import assert from 'node:assert/strict'
import test from 'node:test'
import {replayPresentation} from '../src/flex/playback/observers.ts'
import {replayQuery} from '../src/flex/playback/query.ts'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {PlaybackClock} from '../src/flex/playback/clock.ts'

const movie=makeRecording({commands:['comment','waitForResume','comment','comment'].map(commandType=>({commandType,params:{},result:{}}))})
test('only clock advances trigger one-shot cues, including manual stops and skipped frames',()=>{
  const clock=new PlaybackClock(movie),query=replayQuery(movie,()=>clock.time)
  let source,redraws=0
  const errors=[],frames=[]
  const {port,publish}=replayPresentation(()=>source,()=>redraws++,e=>errors.push(e))
  const off=port.observe(frame=>frames.push(frame))
  port.observe(()=>{throw Error('bad observer')})
  assert.equal(port.query,undefined)
  assert.equal(port.highlight('id'),false)
  assert.equal(frames.length,0)
  source={query,clock,highlight:id=>id==='x',locate:id=>id==='x'?{x:1,y:2,z:3}:undefined}
  publish('mount')
  assert.equal(errors.length,1)
  assert.equal(port.query,query)
  assert.equal(port.highlight('x'),true)
  assert.deepEqual(port.locate('x'),{x:1,y:2,z:3})
  assert.equal(redraws,1)
  clock.play()
  publish('play')
  clock.tick(0)
  clock.tick(1e6)
  publish('tick',0)
  const stop=frames.at(-1)
  assert.ok(stop.action.pause)
  assert.equal(stop.playing,false)
  assert.deepEqual(stop.events.map(e=>e.kind),['ready','pause'])
  assert.throws(()=>{stop.timeMs=2})
  const expected=clock.time
  for(const reason of ['refresh','rate','seek','pause','error']){
    publish(reason,-1)
    assert.deepEqual(frames.at(-1).events,[])
  }
  assert.equal(expected,clock.time)
  clock.play()
  clock.tick(2e6)
  clock.tick(3e6)
  publish('tick',expected)
  assert.equal(frames.at(-1).events.length,2)
  assert.equal(errors.length,1)
  publish('exit')
  source=undefined
  off()
  assert.equal(frames.at(-1).reason,'exit')
  assert.equal(port.query,undefined)
})
test('late subscription samples once, unsubscribe during a frame works and no observer means no query',()=>{
  const clock=new PlaybackClock(movie)
  let reads=0
  const source={clock,query:replayQuery(movie,()=>clock.time)}
  const {port,publish}=replayPresentation(()=>{reads++;return source},()=>{})
  publish('tick',0)
  assert.equal(reads,0)
  const received=[]
  let second
  const first=port.observe(f=>{received.push(f.reason);second?.()})
  second=port.observe(f=>received.push('second '+f.reason))
  publish('pause')
  assert.deepEqual(received,['snapshot','second snapshot','pause'])
  first()
  const count=reads
  publish('exit')
  assert.equal(reads,count)
})
