import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeRecording} from '../src/flex/playback/timeline.ts'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6, a+' vs '+b)
const well={x:60,y:40,z:2,depth:8,xDimension:20,yDimension:10,geometryDefinitionId:'g'}
const def={dimensions:{xDimension:120,yDimension:80,zDimension:10},parameters:{loadName:'test'},
  wells:{A1:well},ordering:[['A1']],innerLabwareGeometry:{g:{heightToVolumeMap:[{height:8,volume:80}]}}}
const at={labwareId:'x',wellName:'A1',pipetteId:'fixture'}
const row=(commandType,params,result={})=>({commandType,params,result})
const declared=row('loadLiquid',{labwareId:'x',liquidId:'blue',volumeByWell:{A1:60}})
function clip(rows,definition=def){
  return makeRecording({pipettes:[{id:'fixture',mount:'left',pipetteName:'p50_single_flex'}],commands:[
    row('loadLabware',{loadName:'test',location:{slotName:'D1'}},{labwareId:'x',definition}),...rows]})
}
const volume=(movie,ms)=>movie.liquidAt(ms).wells.get('x').get('A1').volume
const codes=c=>c.events.flatMap(e=>e.differences?.map(d=>d.code)??[])
const tracked={...at,volume:20,flowRate:4,movement_delay:1,
  trackFromLocation:{origin:'meniscus'},trackToLocation:{origin:'meniscus',volumeOffset:'operationVolume'}}

test('the stationary first second belongs to the same five-second interpolation as the motion',()=>{
  const movie=clip([declared,row('aspirateWhileTracking',tracked)])
  const c=movie.cues.at(-1)
  assert.equal(c.issue,undefined)
  const start=c.stroke.start
  near(c.end-start,5000)
  const z=dt=>movie.motion.sample(start+dt).pose.left
  near(z(1000),z(0))
  near(z(5000),z(0)-2)
  near(z(3000),z(0)-1)
  near(volume(movie,start+5000),40)
  near(volume(movie,start+1000),56)
  near(volume(movie,start+3000),48)
  near(volume(movie,start-1),60)
  near(movie.liquidAt(start+3000).tips.left.get('A1')[0].volume,12)
  assert.deepEqual(c.segments.slice(-2).map(s=>s.kind),['trackingDelay','tracking'])
})

test('illustrative surface follows the minimum prefix balance, unknown geometry never invents a target',()=>{
  const movie=clip([row('aspirateWhileTracking',tracked)])
  assert.ok(codes(movie.cues.at(-1)).includes('tracking-estimated'))
  const missing=clip([row('aspirateWhileTracking',tracked)],{...def,innerLabwareGeometry:{}})
  const c=missing.cues.at(-1)
  assert.ok(codes(c).includes('tracking-unresolved'))
  assert.deepEqual(missing.motion.sample(c.start).pose,missing.motion.sample(c.end).pose)
  near(c.end-c.start,5000)
})

test('dispense follows explicit well offsets while holding total visual time fixed',()=>{
  const from={origin:'bottom',offset:{x:2,z:1}},to={origin:'top',offset:{x:-1,z:-2}}
  const movie=clip([row('dispenseWhileTracking',{...tracked,trackFromLocation:from,trackToLocation:to})])
  const c=movie.cues.at(-1)
  const a=movie.motion.sample(c.stroke.start).pose,b=movie.motion.sample(c.end).pose
  near(b.left-a.left,5)
  near(b.x-a.x,-3)
  near(c.end-c.stroke.start,5000)
})

test('a distinct recorded endpoint takes precedence over a missing surface, a stale start does not',()=>{
  const settings={...tracked,trackFromLocation:{origin:'bottom',offset:{z:2}}}
  const shape={...def,innerLabwareGeometry:{}}
  const [x,y,z]=clip([],shape).layout.initial.get('x').position
  const run=dz=>clip([row('aspirateWhileTracking',settings,{position:{x:x+60,y:y+40,z:z+4+dz}})],shape)
  const movie=run(3),cue=movie.cues.at(-1)
  near(movie.motion.sample(cue.end).pose.left-movie.motion.sample(cue.stroke.start).pose.left,3)
  assert.ok(codes(run(0).cues.at(-1)).includes('tracking-unresolved'))
})

test('the probe returns to its reference and only numeric readings supply the measured low point',()=>{
  for(const [z,low,tag] of [[3,3,undefined],[null,1,'probe-not-detected'],['SimulatedProbeResult',1,'probe-illustration']]){
    const movie=clip([row('tryLiquidProbe',at,{position:{x:60,y:40,z:120},z_position:z})])
    const c=movie.cues.at(-1),down=c.segments.find(s=>s.kind==='probe')
    const floor=movie.layout.initial.get('x').position[2]+well.z
    const pose=movie.motion.sample(c.end).pose
    near(movie.motion.sample(down.end).pose.left-pose.left,floor+low-120)
    assert.deepEqual(movie.motion.sample(down.start).pose,pose)
    assert.deepEqual(codes(c),tag?[tag]:[])
    assert.equal(movie.liquidAt(c.end).wells.size,0)
  }
})

test('even a late motion failure excludes unreachable commands from inferred opening amounts',()=>{
  const movie=clip([row('aspirateWhileTracking',tracked),row('moveToCoordinates',{pipetteId:'fixture'}),
    row('aspirateWhileTracking',tracked)])
  assert.equal(movie.cues.length,3)
  assert.ok(movie.cues.at(-1).issue)
  near(volume(movie,0),20)
  near(volume(movie,movie.duration),0)
})
