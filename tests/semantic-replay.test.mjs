import assert from 'node:assert/strict'
import test from 'node:test'
import { makeRecording } from '../src/flex/playback/timeline.ts'
import { checkSource, inspectSemantics } from '../scripts/audit-semantics.mjs'

// Empty display fixture matching playback-carry-audit. No Python source,
// protocol execution, connection to hardware or reports as test inputs.
function fixture(strategy = 'usingGripper', target = 'C1') {
  const data = {commands:[
    {commandType:'loadLabware', params:{
      loadName:'opentrons_tough_pcr_auto_sealing_lid', location:{slotName:'D1'},
    }, result:{labwareId:'cover', definition:{
      namespace:'opentrons', version:2, gripHeightFromLabwareBottom:7.91,
      dimensions:{xDimension:127.7, yDimension:85.48, zDimension:12.8},
    }}},
    {commandType:'moveLabware', params:{
      strategy, labwareId:'cover', newLocation:{slotName:target},
      pickUpOffset:{x:0,y:0,z:0}, dropOffset:{x:0,y:0,z:0},
    }, result:{}},
  ]}
  return {data, movie:makeRecording(structuredClone(data))}
}

function changedPose(movie, replace) {
  const sample = ms => {
    const frame = movie.motion.sample(ms)
    const objects = new Map(frame.objects)
    objects.set('cover', replace(ms, objects.get('cover')))
    return {...frame, objects}
  }
  return {...movie, motion:{sample}}
}

test('independent intent catches a wrong destination even when the record and display agree', () => {
  const expected = {loads:['D1'], models:['opentrons_tough_pcr_auto_sealing_lid'], carry:['L1>C1']}
  const good = fixture()
  assert.equal(inspectSemantics(good.data, good.movie, {expected}).counts.gripper, 1)
  const wrong = fixture('usingGripper', 'B1')
  assert.equal(inspectSemantics(wrong.data, wrong.movie).counts.gripper, 1)
  assert.throws(() => inspectSemantics(wrong.data, wrong.movie, {expected}), /source carry/)
  assert.throws(() => checkSource(fixture('manualMoveWithPause').data.commands, expected), /automatic transfer/)
})

test('correct endpoints cannot hide a missing grip or a single wrong in-flight sample', () => {
  const {data,movie} = fixture()
  const [load,move] = movie.cues
  const attach = move.events.find(e => e.kind === 'attach')
  const release = move.events.find(e => e.kind === 'release')
  const broken = {...movie,cues:[load,{...move,events:move.events.filter(e => e !== attach)}]}
  assert.throws(() => inspectSemantics(data,broken), /single grip/)
  const midpoint = (attach.at + release.at) / 2
  const flicker = changedPose(movie, (ms,obj) => ms === midpoint ? {...obj,held:false} : obj)
  assert.throws(() => inspectSemantics(data,flicker), /carry lost/)
  const jump = changedPose(movie, (ms,obj) => ms === release.at ? {...obj,slot:'D1'} : obj)
  assert.throws(() => inspectSemantics(data,jump), /transfer destination/)
})

test('manual wait is opt-in and a manual handoff cannot move before confirmation', () => {
  for (const strategy of ['manualMoveWithPause','manualMoveWithoutPause']) {
    const {data,movie} = fixture(strategy)
    const [load,move] = movie.cues
    const result = inspectSemantics(data,movie)
    assert.equal(result.counts.manual, 1)
    assert.equal(move.pause, strategy === 'manualMoveWithPause')
    assert.deepEqual([result.evidence[1].from, result.evidence[1].to], ['D1','C1'])
    const broken = {...movie,cues:[load,{...move,pause:!move.pause}]}
    assert.throws(() => inspectSemantics(data,broken), /wait policy/)
    const jump = changedPose(movie,(ms,obj) => ms === move.start ? {...obj,slot:'C1'} : obj)
    assert.throws(() => inspectSemantics(data,jump), /transfer start/)
  }
})

// Pure display doubles exercise the oracle independently of motion, layout,
// liquid bookkeeping and module animation code in the player.
function double(commands) {
  return {cues:commands.map(({commandType},i) => ({command:{commandType}, start:i*100, end:(i+1)*100}))}
}

test('a late arrival and a module with the wrong final lid state are both rejected', () => {
  const commands = [
    {commandType:'loadModule', params:{model:'thermocyclerModuleV2',location:{slotName:'B1'}}, result:{moduleId:'m'}},
    {commandType:'thermocycler/openLid', params:{moduleId:'m'}, result:{}},
    {commandType:'loadLabware', params:{loadName:'fixture',location:{moduleId:'m'}}, result:{labwareId:'plate'}},
  ]
  const expected = {modules:['thermocyclerModuleV2@B1'],open:['M1'],loads:['M1'],models:['fixture'],late:['L1']}
  const inspect = (arrival,opening) => inspectSemantics({commands},{
    ...double(commands),
    layout:{modules:new Map([['m','B1']]), wares:new Map([['plate',{id:'plate',name:'fixture'}]])},
    modules:{sample:() => ({modules:new Map([['m',{opening}]])})},
    motion:{sample:ms => ({objects:new Map(ms >= arrival ? [['plate',{id:'plate',name:'fixture',parentId:'m'}]] : [])})},
  },{expected})
  assert.equal(inspect(200,1).counts.arrival,1)
  assert.throws(() => inspect(0,1), /late arrival visible too early/)
  assert.throws(() => inspect(200,0), /module open state/)
})

test('a silent dropped channel, reversed quantity and unwanted in-place motion are detectable', () => {
  const commands = [
    {commandType:'loadPipette',params:{pipetteName:'p1000_96',mount:'left'},result:{pipetteId:'p'}},
    {commandType:'configureNozzleLayout',params:{pipetteId:'p',configurationParams:{style:'COLUMN'}},result:{}},
    {commandType:'dispenseInPlace',params:{pipetteId:'p',volume:1},result:{volume:1}},
  ]
  const inspect = (delta, move) => inspectSemantics({commands},{
    ...double(commands),
    layout:{pipettes:new Map([['p','left']])},
    liquids:{sample:(i,fraction) => ({tips:{left:new Map([['x',[{volume:8+delta*fraction}]]])}})},
    motion:{sample:ms => ({pose:{x:move ? ms : 0}})},
  })
  assert.equal(inspect(-8,false).counts.contents,1)
  assert.throws(() => inspect(-7,false), /contents delta/)
  assert.throws(() => inspect(8,false), /contents delta/)
  assert.throws(() => inspect(-8,true), /in-place gesture moved/)
})
