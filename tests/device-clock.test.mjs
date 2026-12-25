import test from 'node:test'
import assert from 'node:assert/strict'
import {PlaybackClock} from '../src/flex/playback/clock.ts'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {replayQuery} from '../src/flex/playback/query.ts'
import {replayPresentation} from '../src/flex/playback/observers.ts'

function setup(){
  // Loop coverage needs real time on both sides of the intervention.
  const delay={commandType:'waitForDuration',params:{seconds:0.65},result:{}}
  const movie=makeRecording({commands:[delay,{commandType:'waitForResume',params:{},result:{}},delay,delay]})
  const clock=new PlaybackClock(movie)
  const query=replayQuery(movie,()=>clock.time)
  return {movie,clock,query}
}

test('device time can rewind while wall time advances without forwarding events',()=>{
  const host=setup(),{clock,query}=host
  const bus=replayPresentation(()=>host,()=>{})
  const emitted=[]
  bus.port.observe(f=>emitted.push(...f.events))
  clock.setReverse(true)
  clock.play()
  assert.equal(clock.time,clock.duration)
  clock.tick(100)
  clock.tick(250)
  assert.equal(clock.time,clock.duration-150)
  clock.setSpeed(2)
  clock.tick(550)
  clock.tick(600)
  assert.equal(clock.time,clock.duration-250)
  clock.tick(9000)
  bus.publish('tick',clock.duration)
  assert.equal(clock.time,0)
  assert.deepEqual(emitted,[])
  assert.equal(query.getCurrentAction().step,1)
  assert.equal(clock.playing,false)
  clock.setReverse(false)
  clock.play()
  clock.tick(9500)
  clock.tick(12000)
  assert.equal(clock.playing,false)
  assert.equal(clock.cue.pause,true)
})
test('interval looping exposes exact boundaries, including reverse and manual holds',()=>{
  const {clock,movie}=setup()
  const hold=movie.cues[1].start
  assert.equal(clock.setLoop(800,750),false)
  assert.equal(clock.setLoop(0,Infinity),false)
  assert.ok(clock.setLoop(50,1200))
  assert.equal(clock.time,50)
  clock.play()
  clock.tick(0);clock.tick(1600)
  assert.equal(clock.time,hold)
  assert.equal(clock.playing,false)
  clock.play();clock.tick(1700);clock.tick(2700)
  assert.equal(clock.time,1200)
  assert.ok(clock.playing)
  clock.tick(2800)
  assert.equal(clock.time,50)
  clock.setReverse(true)
  clock.play()
  clock.tick(3100);clock.tick(5000)
  assert.equal(clock.time,50)
  assert.ok(clock.playing)
  clock.tick(5100)
  assert.equal(clock.time,1200)
  clock.seek(0)
  assert.equal(clock.loop,undefined)
  assert.equal(clock.playing,false)
})
test('changing direction does not displace the cursor or affect an independently stopped observer',()=>{
  const {clock}=setup()
  clock.seek(420)
  clock.setReverse(true)
  assert.equal(clock.time,420)
  clock.play()
  clock.tick(7000)
  clock.pause()
  clock.tick(9000)
  assert.equal(clock.time,420)
  clock.setReverse(false)
  assert.equal(clock.time,420)
  clock.play()
  clock.tick(10500)
  clock.tick(10550)
  assert.equal(clock.time,470)
})
