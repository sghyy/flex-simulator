import test from 'node:test'
import assert from 'node:assert/strict'
import { arrivalPose, entranceLight } from '../src/world/arrival.ts'

test('room arrivals settle without altering the final eye pose', () => {
  for (const room of ['show','lab']) for (const playback of [true,false]) {
    const end = playback ? 400 : room === 'lab' ? 1680 : 1380
    const at = ms => arrivalPose(room,playback,true,ms)
    assert.equal(at(end-1).done,false)
    assert.equal(at(end).done,true)
    for (const key of ['rise','glance','push']) assert.ok(Math.abs(at(end)[key])<1e-9)
    for(let i=0;i<end;i+=10) {
      assert.ok(Math.abs(at(i+10).rise-at(i).rise)<.012)
      assert.ok(at(i+10).push<=at(i).push)
      if (playback || room==='show') assert.equal(at(i).glance,0)
      assert.equal(arrivalPose(room,playback,false,i).glance,0)
    }
  }
  assert.ok(arrivalPose('lab',false,true,470).rise<0)
  assert.equal(arrivalPose('lab',false,true,1000).glance,1)
})

test('showroom lights the enclosure first and restores normal exposure before handoff', () => {
  assert.equal(entranceLight(0).cabin, 0)
  assert.ok(entranceLight(355).cabin > 1)
  assert.equal(entranceLight(355).ambient, entranceLight(0).ambient)
  assert.ok(entranceLight(900).ambient > entranceLight(355).ambient)
  assert.deepEqual(entranceLight(1380), { ambient: 1, cabin: 1 })
})

test('viewer push-in settles on the director framing without moving the operator', () => {
  const pose = ms => arrivalPose('show',true,false,ms,true)
  assert.ok(pose(0).push > pose(400).push && pose(400).push > 0)
  assert.equal(pose(849).done,false)
  assert.deepEqual(pose(850),{push:0,rise:0,glance:0,done:true})
})

test('a slow frame finishes the entrance and leaves the live camera unchanged',async()=>{
  const {PerspectiveCamera,Vector3}=await import('three')
  const {roomArrival}=await import('../src/world/arrival.ts')
  globalThis.window=new EventTarget()
  globalThis.document=new EventTarget()
  globalThis.matchMedia=()=>new EventTarget()
  try {
    const camera=new PerspectiveCamera()
    camera.position.set(1,2,3)
    const before=camera.position.clone()
    const entry=roomArrival(camera,()=>{},()=>{})
    for (const [room,replay] of [['show',false],['lab',false],['show',true]]) {
      const end=entry.start(room,replay,replay)
      const now=performance.now()
      entry.apply(now,new Vector3(),true)
      assert.notDeepEqual(camera.position,before)
      entry.restore()
      assert.deepEqual(camera.position,before)
      entry.apply(now+2000,new Vector3(),true)
      assert.equal(entry.active,false)
      await end
      assert.deepEqual(camera.position,before)
    }
  } finally {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.matchMedia
  }
})
