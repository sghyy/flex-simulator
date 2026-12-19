import test from 'node:test'
import assert from 'node:assert/strict'
import { makeRecording } from '../src/flex/playback/timeline.ts'
import { fluidTime } from '../src/flex/playback/fluidTime.ts'
import { PlaybackClock } from '../src/flex/playback/clock.ts'

const still=(commandType,volume=1,flowRate=32)=>({commandType,params:{volume,flowRate},result:{}})
test('only the service interval is scaled by flow, including short strokes',()=>{
  const film=makeRecording({commands:[still('aspirateInPlace'),still('dispenseInPlace',1,16),still('airGapInPlace')]})
  assert.deepEqual(film.cues.map(c=>c.end-c.start),[31.25,62.5,31.25])
  assert.deepEqual(film.motion.sample(0).pose,film.motion.sample(film.duration).pose)
  const clock=new PlaybackClock(film)
  clock.setSpeed(2)
  clock.play()
  clock.tick(0)
  clock.tick(25)
  assert.equal(clock.time,50)
  assert.equal(clock.index,1)
  assert.equal(film.duration,125)
})
test('recorded result overrides requested amount, no implicit second rate multiplier',()=>{
  const item=still('aspirate',100,32)
  item.params.rate=2
  item.result.volume=50
  assert.equal(fluidTime(item).duration,1562.5)
  for(const rate of [0,Infinity,NaN,-1,null]){
    assert.ok(fluidTime(still('dispense',1,rate)).estimated)
  }
})
test('seek reaches the recorded endpoint first and the following stroke holds its pose',()=>{
  const item=still('aspirate',100,32)
  item.params.pipetteId='fixture'
  item.result.position={x:300,y:250,z:115}
  const film=makeRecording({pipettes:[{id:'fixture',mount:'left',pipetteName:'p200_96'}],
    commands:[item,still('dispenseInPlace',100,32)]})
  const [a,b]=film.cues
  assert.ok(a.stroke.start>0)
  assert.equal(a.end-a.stroke.start,3125)
  assert.equal(b.end-b.start,3125)
  assert.deepEqual(film.motion.sample(a.stroke.start).pose,film.motion.sample(b.end).pose)
})
