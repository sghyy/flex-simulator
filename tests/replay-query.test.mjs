import assert from 'node:assert/strict'
import test from 'node:test'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {replayQuery} from '../src/flex/playback/query.ts'
import {transferStrategy} from '../src/flex/playback/semantics.ts'
import {PlaybackClock} from '../src/flex/playback/clock.ts'

const row=(commandType,params={},result={})=>({commandType,params,result})
const plate=row('loadLabware',{loadName:'blank',location:{slotName:'D2'}},
  {labwareId:'x',definition:{dimensions:{xDimension:110,yDimension:75,zDimension:12}}})
const transfer=row('moveLabware',{labwareId:'x',strategy:'manualMoveWithPause',newLocation:{slotName:'B2'}})
const lights=row('setRailLights',{on:false})
const show=()=>makeRecording({commands:[plate,lights,transfer,row('comment',{message:'after'})]})

test('read model follows clock and shared command boundaries, never leaks the recording',()=>{
  const movie=show()
  const clock=new PlaybackClock(movie),q=replayQuery(movie,()=>clock.time)
  const move=movie.cues[2].start
  assert.equal(q.getCurrentAction().subject,'x')
  assert.equal(q.getCurrentAction(move).via,'manual')
  assert.equal(q.getCurrentAction(move).pause,true)
  assert.equal(clock.time,0)
  clock.seek(move)
  const held=q.getCurrentAction()
  assert.equal(held.step,clock.index+1)
  assert.ok(held.handoff.label)
  assert.deepEqual(q.getActiveObjects(),['x'])
  assert.throws(()=>held.objects.push('ghost'))
  assert.throws(()=>{held.handoff.label='ghost'})
  assert.ok(!('params' in held||'command' in held))
  assert.equal(q.getCurrentPhase().step,3)
  const state=q.getCurrentState()
  assert.equal(state.railLights,false)
  assert.throws(()=>{state.pose.x=500})
  const x=q.spaceAt().getWorldPose('x')
  clock.seek(movie.duration)
  assert.equal(q.getCurrentPhase(),undefined)
  assert.equal(q.getCurrentAction().step,4)
  assert.notDeepEqual(q.spaceAt().getWorldPose('x'),x)
  clock.seek(move)
  assert.deepEqual(q.getCurrentAction(),held)
  assert.deepEqual(q.spaceAt().getWorldPose('x'),x)
  assert.equal(q.getModule('unknown'),undefined)
  assert.equal(q.getLiquid('unknown','A1'),undefined)
  assert.equal(q.getTipLayers('left','A1'),undefined)
})
test('events are frozen, future lookups exclude the current time, jumps do not need a scan',()=>{
  const movie=show(),q=replayQuery(movie,()=>0)
  const move=movie.cues[2].start
  const before=q.eventsBetween(-1,move)
  assert.ok(before.some(e=>e.kind==='manual'))
  assert.deepEqual(q.eventsBetween(move,move),[])
  assert.deepEqual(q.eventsBetween(movie.duration,0),[])
  assert.ok(q.getUpcomingEvents(99,move).every(e=>e.startMs>move))
  assert.deepEqual(q.getUpcomingEvents(1),q.eventsBetween(0,Infinity).slice(0,1))
  assert.throws(()=>{before[0].label='changed'})
  assert.throws(()=>{before.length=0})
})
test('diagnostic intervals may span steps, touching ends are excluded, seeking is stateless',()=>{
  const movie=show(),at=movie.cues[1].start,end=movie.cues[2].end
  const item={code:'visual',subject:'x',detail:'note',detailEn:'note',evidence:'inferred',untilMs:end}
  movie.cues[1].events.push({at,kind:'diagnostic',label:'note',en:'note',differences:[item]})
  const q=replayQuery(movie,()=>0)
  assert.equal(q.getDiagnostics(end).length,0)
  const [info]=q.getDiagnostics(end-1)
  assert.equal(info.step,2)
  assert.throws(()=>{info.code='changed'})
  assert.equal(q.getDiagnostics(at)[0].code,'visual')
})
test('reader includes the first failure and never invents later actions',()=>{
  const movie=makeRecording({commands:[lights,row('missing/visual'),lights]})
  const q=replayQuery(movie,()=>movie.duration)
  assert.equal(q.totalSteps,3)
  assert.equal(q.recordedSteps,2)
  assert.ok(q.getCurrentAction().issue)
  assert.equal(q.getCurrentAction(Infinity).step,1)
  assert.equal(q.getCurrentAction(1e20).step,2)
})
test('transfer strategy is shared by layout, continuity, clock and action decoding',()=>{
  assert.deepEqual(transferStrategy('manualMoveWithoutPause'),{via:'manual',pause:false})
  assert.deepEqual(transferStrategy('manualMoveWithPause'),{via:'manual',pause:true})
  assert.deepEqual(transferStrategy('usingGripper'),{via:'gripper',pause:false})
  assert.equal(transferStrategy('manual'),undefined)
})

test('event sources stay addressable at shared boundaries and static hardware never contains a staged prop',()=>{
  const movie=show(),q=replayQuery(movie,()=>0)
  assert.equal(q.getHardwarePart('D2'),undefined)
  const step=q.getAction(3)
  assert.equal(step.subject,'x')
  assert.equal(step.step,3)
  assert.equal(q.getCurrentAction(step.endMs).step,4)
  assert.equal(q.getAction(0),undefined)
  assert.equal(q.getAction(5),undefined)
  assert.equal(q.getAction(2.5),undefined)
  const fixture=makeRecording({commands:[
    row('loadModule',{model:'thermocyclerModuleV2',location:{slotName:'B1'}},{moduleId:'lid'}),lights]})
  const ref=replayQuery(fixture,()=>0)
  assert.equal(ref.getHardwarePart('B1'),'cycler')
  assert.ok(Object.isFrozen(ref.getModule('lid')))
})
