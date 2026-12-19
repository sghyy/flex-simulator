import test from 'node:test'
import assert from 'node:assert/strict'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {inspectTimeline} from '../scripts/audit-timeline.mjs'
import anchors from '../data/kinematics/anchors.json' with {type:'json'}

// Expected centres use opposite, independently chosen fixture corners.
// The production code collects all registered anchors and computes extents.
const near=(a,b)=>assert.ok(Number.isFinite(a) && Math.abs(a-b)<1e-6, a+' != '+b)
const point={x:300,y:250,z:115}
const row={style:'ROW',primaryNozzle:'H12'}
const half={style:'QUADRANT',primaryNozzle:'H12',backLeftNozzle:'E7',frontRightNozzle:'H12'}
const one={style:'SINGLE',primaryNozzle:'H1'}
const area='moveToAddressableArea', specific=area+'ForDropTip'

function check(config,commandType,flag,a,b) {
  const params={pipetteId:'fixture',addressableAreaName:'movableTrashB3',
    forceDirect:true,offset:{x:29,y:8,z:0},alternateDropLocation:true}
  if(flag!==undefined)params.ignoreTipConfiguration=flag
  const commands=[
    {commandType:'configureNozzleLayout',params:{pipetteId:'fixture',configurationParams:config},result:{}},
    {commandType,params,result:{position:point}},
    {commandType:'moveToCoordinates',params:{pipetteId:'fixture'},result:{position:point}}
  ]
  const data={pipettes:[{id:'fixture',mount:'left',pipetteName:'p200_96'}],commands}
  const movie=makeRecording(data)
  assert.equal(movie.cues.at(-1).issue,undefined)
  const sites=anchors.parts.head200.anchors
  const {gantry,carriage,left}=anchors.mounts
  function verify(ms,first,last) {
    const pose=movie.motion.sample(ms).pose
    const x=sites[first],y=sites[last]
    for(const [i,k] of ['x','y','left'].entries())
      near(pose[k]+gantry[i]+carriage[i]+left[i]+(x[i]+y[i])/2,Object.values(point)[i])
  }
  verify(movie.duration,config.primaryNozzle,config.primaryNozzle)
  verify(movie.cues[1].end,a,b)
  verify(movie.cues[2].start,a,b)
  assert.equal(inspectTimeline(data,{},movie).endpoints,2)
  const sample=movie.motion.sample
  movie.motion.sample=ms=>{
    const frame=sample(ms)
    return ms===movie.cues[1].end?{...frame,pose:{...frame.pose,x:frame.pose.x+0.01}}:frame
  }
  assert.throws(()=>inspectTimeline(data,{},movie),/#2 · 场景参考点与记录终点/)
}
for(const config of [row,half,one]){
  test('area result is a whole-array reference, already includes offsets · '+config.style,()=>{
    for(const [type,flag] of [[area,undefined],[specific,true],[specific,undefined]])
      check(config,type,flag,'A1','H12')
  })
}
test('recorded layout-centre option only changes the addressed area projection',()=>{
  check(row,specific,false,'H1','H12')
  check(half,specific,false,'E7','H12')
  check(one,specific,false,'H1','H1')
})

// Display-only records. Deliberately share the load name and category across
// two definitions. Nothing about the model name selects the reference.
function wellScene(entries,config=half) {
  const pipetteId='fixture'
  const loads=['marked','plain'].map((labwareId,i)=>({
    commandType:'loadLabware',params:{loadName:'test',location:{slotName:i?'C1':'D1'}},
    result:{labwareId,definition:{
      dimensions:{xDimension:120,yDimension:80,zDimension:10},
      metadata:{displayCategory:'reservoir'},
      parameters:{loadName:'test',quirks:i?[]:['centerMultichannelOnWells','offsetPipetteFor96GridSubwells']},
      wells:{A1:{x:60,y:40,z:2,depth:8,xDimension:108,yDimension:72}},ordering:[['A1']],
    }},
  }))
  const movie=makeRecording({pipettes:[{id:pipetteId,mount:'left',pipetteName:'p200_96'}],
    commands:[...loads,
      {commandType:'configureNozzleLayout',params:{pipetteId,configurationParams:config},result:{}},
      ...entries.map(([commandType,params,position])=>({
        commandType,params:{pipetteId,...params},result:position?{position}:{},
      })),
    ]})
  assert.equal(movie.cues.length,entries.length+3)
  assert.equal(movie.cues.at(-1).issue,undefined)
  return index=>movie.motion.sample(movie.cues[index+3].end).pose
}
const marked={labwareId:'marked',wellName:'A1'}
const shifted={...marked,wellLocation:{offset:{x:4,y:-2,z:1}}}
const moved={x:point.x+4,y:point.y-2,z:point.z+1}
const assertShift=(a,b,x,y,z)=>{
  near(b.x-a.x,x)
  near(b.y-a.y,y)
  near(b.left-a.left,z)
}

test('a saved XY offset moves the endpoint once, and in-place records preserve it across seeks',()=>{
  const pose=wellScene([
    ['moveToWell',marked,point],
    ['moveToWell',shifted,moved],
    ['aspirateInPlace'],
    ['dispenseInPlace'],
    ['moveToCoordinates',{coordinates:moved},moved],
    ['aspirateInPlace'],
    ['moveToWell',{...marked,labwareId:'plain'},moved],
  ])
  assert.deepEqual(pose(6),pose(4))
  assert.deepEqual(pose(5),pose(4))
  // H12 vs centre of E7..H12, measured from the anchor spacing.
  assertShift(pose(3),pose(4),-22.5,13.5,0)
  assert.deepEqual(pose(3),pose(1))
  assert.deepEqual(pose(2),pose(1))
  assertShift(pose(0),pose(1),4,-2,1)
})

test('all recorded well endpoints share one reference even with an explicit offset',()=>{
  const types=['moveToWell','aspirate','dispense','blowout','touchTip','liquidProbe',
    'tryLiquidProbe','aspirateWhileTracking','dispenseWhileTracking']
  const pose=wellScene([['moveToCoordinates',{},moved],...types.map(type=>[type,shifted,moved])],{style:'ALL'})
  for(const i of types.keys())assertShift(pose(0),pose(i+1),-49.5,31.5,0)
})

test('switching layouts at the same endpoint changes only the active array reference',()=>{
  const pose=wellScene([
    ['moveToWell',marked,point],
    ['configureNozzleLayout',{configurationParams:{style:'SINGLE',primaryNozzle:'A1'}}],
    ['moveToWell',marked,point],
    ['configureNozzleLayout',{configurationParams:{style:'ALL'}}],
    ['moveToWell',marked,point],
  ],{style:'ALL'})
  assert.deepEqual(pose(4),pose(0))
  assertShift(pose(0),pose(2),49.5,-31.5,0)
  assert.deepEqual(pose(1),pose(0))
})
