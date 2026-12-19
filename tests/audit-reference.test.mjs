import test from 'node:test'
import assert from 'node:assert/strict'
import { inspectTimeline } from '../scripts/audit-timeline.mjs'
import { makeRecording } from '../src/flex/playback/timeline.ts'

// Synthetic display data. The primary label deliberately differs from the
// back-left label so that using its row or column cannot pass accidentally.
function recording(ordering,centered) {
  const definition={
    dimensions:{xDimension:120,yDimension:80,zDimension:10},
    parameters:{quirks:centered?['centerMultichannelOnWells']:[]},
    ordering,
    wells:Object.fromEntries(ordering.flat().map((key,i)=>[
      key,{x:12+i*10,y:25,z:3,depth:7,diameter:6},
    ])),
  }
  const configurationParams={style:'QUADRANT',primaryNozzle:'H12',backLeftNozzle:'E7',frontRightNozzle:'H12'}
  const pipetteId='fixture',labwareId='custom'
  const position={x:200,y:160,z:100}
  return {
    pipettes:[{id:pipetteId,mount:'left',pipetteName:'p200_96'}],
    commands:[
      {commandType:'loadLabware',params:{location:{slotName:'D2'}},result:{labwareId,definition}},
      {commandType:'configureNozzleLayout',params:{pipetteId,configurationParams},result:{}},
      {commandType:'moveToWell',params:{pipetteId,labwareId,wellName:'A1'},result:{position}},
      {commandType:'moveToCoordinates',params:{pipetteId},result:{position}},
    ],
  }
}

for(const [ordering,mode,edge] of [
  [[['A1']], 'xy', 'E7–H12'],
  [[['A1','B1']], 'x', 'E7–E12'],
  [[['A1'],['A2']], 'y', 'E7–H7'],
]){
  test('timeline audit rejects a primary-only projection for '+mode,()=>{
    const raw=recording(ordering,true)
    const old=makeRecording(recording(ordering,false))
    assert.throws(()=>inspectTimeline(raw,{},old),new RegExp('#3 · 场景参考点与记录终点 '+mode+' '+edge))
    assert.deepEqual(inspectTimeline(raw).references,{[mode]:1,primary:1})
  })
}

test('an unmarked object or a small two-dimensional grid retains the primary reference',()=>{
  assert.deepEqual(inspectTimeline(recording([['A1']],false)).references,{primary:2})
  assert.deepEqual(inspectTimeline(recording([['A1','B1'],['A2','B2']],true)).references,{primary:2})
})

const relative=x=>({
  commandType:'moveRelative',params:{pipetteId:'fixture',axis:'x',distance:1},
  result:{position:{x,y:160,z:100}},
})
for(const mode of ['xy','whole','layout']){
  test('the audit follows consecutive relative points from '+mode+' until an absolute point',()=>{
    const data=recording([['A1']],true)
    const target=data.commands[2]
    if(mode!=='xy'){
      target.commandType='moveToAddressableAreaForDropTip'
      target.params={pipetteId:'fixture',addressableAreaName:'movableTrashB3',ignoreTipConfiguration:mode==='whole'}
    }
    data.commands.splice(3,0,relative(201),{commandType:'comment',params:{message:'marker'}},relative(202))
    data.commands.push(relative(201))
    assert.deepEqual(inspectTimeline(data).references,{[mode]:3,primary:2})
  })
}

test('a relative point with inconsistent displacement does not inherit a stale reference',()=>{
  const data=recording([['A1']],true)
  data.commands.splice(3,0,relative(215))
  assert.deepEqual(inspectTimeline(data).references,{xy:1,primary:2})
})
