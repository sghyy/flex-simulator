import test from 'node:test'
import assert from 'node:assert/strict'
import { arrivalPose } from '../src/world/arrival.ts'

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
