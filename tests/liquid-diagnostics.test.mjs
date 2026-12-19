import test from 'node:test'
import assert from 'node:assert/strict'
import {annotateLiquids,surfaceDifference} from '../src/flex/playback/diagnostics.ts'
import {liquidSampler} from '../src/flex/playback/liquidSampling.ts'
import {toolGeometry} from '../src/flex/motion/tips.ts'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {navigationIndex} from '../src/flex/timeline/navigation.ts'
import {replayReport} from '../src/flex/playback/report.ts'

test('surface evidence requires an opening inside the aperture and outside the tolerance',()=>{
  const round={diameter:4}
  assert.ok(surfaceDifference(1,1,5,round,4,false))
  assert.ok(surfaceDifference(0,0,3,round,4,true))
  for(const [x,y,z] of [[2,2,3],[0,0,3.91],[0,0,-3],[0,0,4.1]])
    assert.ok(!surfaceDifference(x,y,z,round,4,true))
  assert.ok(!surfaceDifference(3,0,5,{xDimension:6,yDimension:10},4,false))
})

test('the reported interval uses the mounted opening and never alters scene or balance',()=>{
  const geometry={heightToVolumeMap:[{height:8,volume:80}]}
  const well={x:1,y:1,z:1,depth:8,geometryDefinitionId:'g',diameter:8}
  const ware={id:'x',definition:{wells:{A1:well},innerLabwareGeometry:{g:geometry}}}
  const layout={assembly:{left:{part:'single50'}},wares:new Map([['x',ware]])}
  const tool=toolGeometry(layout,'left')
  const current={pose:{x:1-tool.primary[0],y:1-tool.primary[1],left:1-tool.primary[2]+30+4},
    objects:new Map([['x',{position:[0,0,0]}]]),tips:{left:{matches:[{...tool.mouths[0],entity:{}}],length:30}}}
  const saved=structuredClone(current)
  const testFrame=(commandType,estimated=false)=>{
    const cue={command:{index:0,commandType,params:{volume:20},result:{}},
      start:0,end:1000,stroke:{start:200,end:1000},events:[]}
    const track={change:()=>({side:'left',labwareId:'x',mouths:['A1'],wells:['A1'],differences:[]}),
      sample:()=>({wells:new Map([['x',new Map([['A1',{volume:50,estimated}]])]])})}
    annotateLiquids([cue],track,layout,{sample:()=>current})
    return liquidSampler([cue],track)
  }
  const air=testFrame('airGapInPlace')
  assert.equal(air(200).differences[0].code,'air-submerged')
  assert.equal(air(199).differences.length,0)
  const intake=testFrame('aspirate')
  assert.equal(intake(300).differences.length,0)
  assert.equal(intake(900).differences[0].code,'liquid-above')
  assert.equal(intake(1000).differences.length,0)
  assert.equal(testFrame('airGapInPlace',true)(500).differences[0].severity,'info')
  assert.deepEqual(current,saved)
})

test('known partial shortage becomes a single marker exactly at depletion after approach',()=>{
  const definition={dimensions:{xDimension:120,yDimension:80,zDimension:10},parameters:{loadName:'test'},
    wells:{A1:{depth:6,diameter:5,x:10,y:10,z:1}},ordering:[['A1']]}
  const movie=makeRecording({pipettes:[{id:'fixture',mount:'left',pipetteName:'p50_single_flex'}],commands:[
    {commandType:'loadLabware',params:{location:{slotName:'D1'},loadName:'test'},result:{definition,labwareId:'w'}},
    {commandType:'loadLiquid',params:{labwareId:'w',liquidId:'red',volumeByWell:{A1:5}},result:{}},
    {commandType:'aspirate',params:{pipetteId:'fixture',labwareId:'w',wellName:'A1',volume:10,flowRate:1},
      result:{position:{x:10,y:10,z:5}}}]})
  const s=movie.cues.at(-1).stroke
  const mark=s.start+5000
  assert.equal(movie.liquidAt(mark-1).differences.length,0)
  assert.equal(movie.liquidAt(mark).differences[0].code,'liquid-shortage')
  assert.equal(movie.liquidAt(mark+1000).tips.left.get('A1').at(-1).kind,'shortage')
  const report=replayReport(movie,navigationIndex(movie))
  assert.equal(report.differences.length,1)
  assert.equal(report.differences[0].atMs,mark)
  assert.equal(report.liquids.strokes,1)
  assert.equal(report.liquids.strokeMs,10000)
})

test('the detached tip stops contributing to the viewer at the ownership boundary',()=>{
  const sample=liquidSampler([{start:0,end:12,events:[{kind:'detach',at:4}]}],
    {change:()=>undefined,sample:(_,p)=>({tips:p===1?{}:{left:'attached'}})})
  assert.deepEqual(sample(4).tips,{})
  assert.equal(sample(3).tips.left,'attached')
})
