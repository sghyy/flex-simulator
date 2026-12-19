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
