import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Mesh,MeshBasicMaterial,BoxGeometry} from 'three'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {PlaybackClock} from '../src/flex/playback/clock.ts'
import {handoffProjection} from '../src/flex/playback/handoffView.ts'

const load={commandType:'loadLabware',params:{location:{slotName:'C2'},loadName:'empty'},
  result:{labwareId:'plate',definition:{dimensions:{xDimension:120,yDimension:80,zDimension:12}}}}
const move=(slotName,pause=true)=>({commandType:'moveLabware',params:{
  labwareId:'plate',strategy:pause?'manualMoveWithPause':'manualMoveWithoutPause',newLocation:{slotName}},result:{}})
const movie=makeRecording({commands:[load,move('A3'),move('C2'),move('D1',false)]})
const [,out,back,noPause]=movie.cues
const place=t=>movie.instances(t).getParent('plate')

test('consecutive manual waits hold their original branch at any speed, scrubbing does not replay waits',()=>{
  assert.equal(movie.cues.length,4)
  for(const rate of [.25,1,8]){
    const clock=new PlaybackClock(movie)
    clock.setSpeed(rate)
    for(const [cue,at] of [[out,'C2'],[back,'A3']]){
      clock.play()
      clock.tick(0)
      clock.tick(100000)
      assert.equal(clock.playing,false)
      assert.equal(clock.time,cue.start)
      assert.equal(place(clock.time),at)
      assert.equal(cue.end-cue.start,1200)
      assert.equal(cue.events.find(e=>e.kind==='release').at,cue.start+600)
    }
    clock.play()
    clock.tick(0)
    clock.tick(100000)
    assert.equal(place(clock.time),'D1')
    assert.equal(clock.time,movie.duration)
    clock.seek(noPause.start+700)
    assert.equal(place(clock.time),'D1')
    clock.seek(out.start+400)
    assert.equal(place(clock.time),'C2')
    assert.equal(clock.playing,false)
  }
})

test('the only parent change occurs while invisible, with no gripper animation',()=>{
  const a=movie.motion.sample(out.start)
  assert.equal(a.handoff.opacity,1)
  for(const delta of [0,1,-1,-20,20]){
    const frame=movie.motion.sample(out.start+600+delta)
    assert.equal(frame.handoff.opacity,0)
    assert.deepEqual(frame.pose,a.pose)
    assert.equal(frame.jawWidthMm,a.jawWidthMm)
    assert.equal(frame.objects.get('plate').slot,delta<0?'C2':'A3')
  }
  assert.equal(movie.motion.sample(movie.duration).handoff,undefined)
})

test('mesh fade affects the entire moving branch without changing shared materials or leaking on rewind',()=>{
  const root=new Group(),object=new Group(),child=new Group()
  const material=new MeshBasicMaterial()
  const mesh=new Mesh(new BoxGeometry(),material)
  child.add(mesh)
  object.add(child)
  root.add(object)
  const fx=handoffProjection(root,movie.layout)
  for(const dt of [300,600,900,0,330]){
    const h=movie.motion.sample(out.start+dt).handoff
    fx.apply(h,object)
    assert.equal(object.position.y,h.lift/1000)
    assert.equal(material.opacity,1)
    assert.equal(object.visible,h.opacity>0)
    if(object.visible)assert.equal(mesh.material.opacity,h.opacity)
    assert.ok(root.getObjectByName('handoff-target'))
    fx.clear()
    assert.equal(root.children.length,1)
    assert.equal(mesh.material,material)
    assert.equal(object.position.y,0)
    assert.ok(object.visible)
  }
  fx.dispose()
  mesh.geometry.dispose()
  material.dispose()
})
