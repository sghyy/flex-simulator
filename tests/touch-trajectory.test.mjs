import test from 'node:test'
import assert from 'node:assert/strict'
import { touchPath } from '../src/flex/motion/touch.ts'
import { makeRecording } from '../src/flex/playback/timeline.ts'

const well={x:60,y:40,z:2,depth:8,xDimension:20,yDimension:10}
const def={dimensions:{xDimension:120,yDimension:80,zDimension:10},parameters:{loadName:'test'},
  wells:{A1:well},ordering:[['A1']]}
test('rectangular openings distinguish relative and absolute inset, preserve centre and Z',()=>{
  const path=(radius,mm)=>touchPath([4,7,8],def,'A1','left','D1',[],radius,mm)
  assert.deepEqual(path(0.8,0),[[12,7,8],[-4,7,8],[4,7,8],[4,11,8],[4,3,8],[4,7,8]])
  assert.equal(path(1,2)[3][1],10)
  assert.equal(touchPath([0,0,0],def,'A1','right','B3',[])[0][0],-10)
  assert.equal(touchPath([0,0,0],def,'A1','right','B2',['B1'])[0][0],-10)
  assert.equal(touchPath([0,0,0],def,'A1','left','B2',['B3+']).length,5)
})
test('only the six lateral legs respond to touch speed, seek returns to centre',()=>{
  const film=speed=>makeRecording({pipettes:[{id:'fixture',mount:'left',pipetteName:'p50_single_flex'}],commands:[
    {commandType:'loadLabware',params:{loadName:'test',location:{slotName:'D1'}},result:{labwareId:'x',definition:def}},
    {commandType:'touchTip',params:{labwareId:'x',pipetteId:'fixture',wellName:'A1',speed},result:{position:{x:60,y:40,z:120}}},
  ]})
  const a=film(5),b=film(50)
  const start=m=>m.cues[1].segments.filter(s=>s.kind==='touch')
  assert.equal(start(a).length,6)
  assert.equal(start(a)[0].start,start(b)[0].start)
  assert.ok(a.duration>b.duration)
  const center=a.motion.sample(a.duration).pose
  for(const seg of start(a).reverse())assert.equal(a.motion.sample(seg.end).pose.left,center.left)
  assert.deepEqual(a.motion.sample(start(a)[0].start).pose,center)
  assert.equal(a.motion.sample(start(a)[0].end).pose.x-center.x,10)
})
