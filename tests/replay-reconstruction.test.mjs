import test from 'node:test'
import assert from 'node:assert/strict'
import {loadBuiltin} from '../src/flex/playback/builtins.ts'
import {readClip} from '../src/flex/playback/directory.ts'
import {recordingData} from '../src/flex/playback/replayFile.ts'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {PlaybackClock} from '../src/flex/playback/clock.ts'
import {navigationIndex} from '../src/flex/timeline/navigation.ts'
import {home} from '../src/flex/motion/gantry.ts'

const step=(commandType,params={},result={})=>({commandType,params,result,status:'succeeded'})
const wait=seconds=>step('waitForDuration',{seconds})
const tasks=(...task_ids)=>step('waitForTasks',{task_ids})
const compile=(...commands)=>makeRecording({commands})
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b)

for(const [id,first,next,side,other] of [
  ['pierce',210,211,'right','left'],['pierce',263,264,'left','right'],['kapa',35,40,'left','right'],
])test(id+' #'+first+' keeps inactive Z clear across reference invalidation',async()=>{
  const data=recordingData(await loadBuiltin(id))
  const pipetteId=data.commands[next-1].params.pipetteId
  let original
  for(const extra of [null,step('comment'),step('configureNozzleLayout',{pipetteId,configurationParams:{style:'ALL'}}),
    step('retractAxis',{axis:other+'Z'}),step('home',{axes:[other+'Z']}),
    step('robot/moveAxesRelative',{axis_map:{[other+'Z']:0}})]){
    const commands=data.commands.slice(0,next+3)
    if(extra)commands.splice(next-1,0,extra)
    const movie=makeRecording({...data,commands})
    assert.equal(movie.cues.at(-1).issue,undefined)
    const cue=movie.cues[next-1+Number(!!extra)]
    const xy=cue.segments.find(s=>s.kind==='xy')
    assert.ok(movie.motion.sample(movie.cues[first-1].end).pose[side]<-1)
    assert.equal(cue.segments[0].kind,'lift',extra?.commandType)
    for(const t of [xy.start,(xy.start+xy.end)/2,cue.end,movie.cues.at(-1).end,xy.start])
      near(movie.motion.sample(t).pose[side],0)
    original??=cue.end-cue.start
    near(cue.end-cue.start,original)
  }
})

test('stroke sampling and segment navigation use exactly the same boundary after travel',async()=>{
  const movie=makeRecording(await loadBuiltin('pierce'))
  assert.ok(movie.cues[89].stroke)
  for(const cue of movie.cues){
    if(!cue.stroke)continue
    const parts=cue.segments.filter(s=>['aspirate','dispense','blowout','air','trackingDelay','tracking'].includes(s.kind))
    assert.equal(cue.stroke.start,parts[0].start)
    assert.equal(cue.stroke.end,parts.at(-1).end)
  }
})

const move=step('robot/moveAxesRelative',{axis_map:{x:18,y:24,leftZ:-65}})
test('post-run home has a separate interval, keeps original indices and waits for resume',()=>{
  const m=compile(move,step('home',{axes:['rightZ']}),step('waitForResume'))
  assert.equal(m.count,3)
  assert.equal(m.cues.length,3)
  assert.equal(m.finish.start,m.cues[2].end)
  assert.ok(m.finish.end===m.duration && m.duration>m.finish.start)
  assert.equal(navigationIndex(m).active(m.duration-1).kind,'finishHome')
  const clock=new PlaybackClock(m)
  clock.play();clock.tick(0);clock.tick(1e7)
  assert.equal(clock.time,m.cues[2].start)
  assert.equal(m.motion.sample(clock.time).pose.left,-65)
  clock.play();clock.tick(0);clock.tick(1e7)
  assert.equal(clock.ended,true)
  assert.deepEqual(m.motion.sample(clock.time).pose,home)
  clock.seek(m.finish.start)
  assert.equal(m.motion.sample(clock.time).pose.left,-65)
  assert.deepEqual(m.motion.sample(m.duration).pose,home)
})

test('no invented finish on failed, unsupported, stopped or partial records, no duplicate full home',()=>{
  for(const m of [compile(move,step('custom')),compile(move,{...step('home'),status:'failed'}),
    makeRecording({status:'stopped',commands:[move]}),makeRecording({commands:[{...move,status:undefined}]})]){
    assert.equal(m.finish,undefined)
    assert.equal(m.motion.sample(m.duration).pose.left,-65)
  }
  const m=compile(move,step('home'))
  assert.equal(m.duration,m.cues.at(-1).end)
  assert.deepEqual(m.motion.sample(m.duration).pose,home)
})

test('module tasks have distinct producers and unavailable times stay unresolved',async()=>{
  for(const [id,pairs] of [['clip-9d314ffacd',[[254,782],[788,792]]],['clip-0bbe2fc2ad',[[1490,1491]]]]){
    const m=makeRecording(await readClip(id))
    for(const [from,to] of pairs){
      const cue=m.cues[to-1]
      assert.deepEqual(cue.wait.producers,[from-1])
      assert.equal(cue.wait.unresolved.length,1)
      assert.notEqual(cue.timing,'recorded')
      assert.equal(cue.cost.unknown,true)
    }
    if(id==='clip-9d314ffacd')near(m.cues[793].end-m.cues[792].start,600000)
  }
})

test('timers overlap, metadata is free, unknown references never silently complete',()=>{
  const m=compile(step('createTimer',{time:4},{taskId:'a'}),wait(1),
    step('createTimer',{time:2},{task_id:'b'}),step('comment'),tasks('a','b'),tasks('a'),tasks('missing'))
  near(m.cues[0].cost.end,0)
  near(m.cues[2].cost.end,1000)
  near(m.cues[4].cost.end,4000)
  near(m.cues[5].cost.end,4000)
  near(m.cues[3].cost.start,m.cues[3].cost.end)
  assert.deepEqual(m.cues[6].wait.unresolved,['missing'])
  assert.equal(m.estimate.complete,false)
  assert.equal(compile(wait(0.005)).duration,5)
  assert.equal(compile(wait(0)).estimate.duration,0)
})

const load=(model='thermocyclerModuleV2',slotName='B1')=>step('loadModule',{model,location:{slotName}},{moduleId:'m'})
const mod=(type,params={},result={})=>step(type,{moduleId:'m',...params},result)

test('an extended profile overlaps work and is charged only at the first successful barrier',()=>{
  const cycle={repetitions:3,steps:[{holdSeconds:2},{holdSeconds:3}]}
  const m=compile(load(),mod('thermocycler/startRunExtendedProfile',{profileElements:[cycle]},{taskId:'p'}),
    wait(5),tasks('p'),tasks('p'))
  const [,,work,first,again]=m.cues
  near(first.cost.end,15000)
  near(first.wait.ms,15000-work.cost.end)
  assert.equal(first.cost.unknown,true)
  assert.equal(again.wait.ms,0)
  assert.equal(again.wait.unknown,false)
  const sync=compile(load(),mod('thermocycler/runExtendedProfile',{profileElements:[cycle,{holdSeconds:7}]}))
  near(sync.cues[1].end-sync.cues[1].start,22000)
  assert.equal(sync.estimate.complete,false)
})

test('recorded rate and holds use the last confirmed channel, never an arbitrary ambient temperature',()=>{
  const target=mod('thermocycler/setTargetBlockTemperature',{celsius:10},{taskId:'one'})
  const pending=mod('thermocycler/setTargetBlockTemperature',{celsius:14,ramp_rate:2,holdTimeSeconds:8},{taskId:'two'})
  const m=compile(load(),target,tasks('one'),pending,wait(1),mod('thermocycler/waitForBlockTemperature'),tasks('two'))
  assert.equal(m.cues[2].wait.unknown,true)
  near(m.cues[5].cost.end-m.cues[3].cost.start,10000)
  assert.equal(m.cues[6].wait.ms,0)
})

test('replaced background work stays distinct from a concurrent channel and duplicate IDs are ambiguous',()=>{
  const target=id=>mod('heaterShaker/setTargetTemperature',{celsius:20},{taskId:id})
  const m=compile(load('heaterShakerModuleV1'),target('a'),
    mod('heaterShaker/setShakeSpeed',{rpm:100},{taskId:'spin'}),target('b'),tasks('a','b','spin'))
  assert.deepEqual(m.cues[4].wait.conflicts,['a'])
  assert.deepEqual(m.cues[4].wait.producers,[1,3,2])
  const timer=step('createTimer',{time:1},{taskId:'t'})
  assert.deepEqual(compile(timer,timer,tasks('t')).cues[2].wait.unresolved,['t'])
})

test('changing wait speed across boundaries is reversible and never skips an intervention',()=>{
  const m=compile(wait(600),step('setRailLights',{on:true}),wait(10),step('pause'),wait(3))
  const clock=new PlaybackClock(m),total=m.duration
  clock.setWaitSpeed(20)
  clock.play();clock.tick(0);clock.tick(30050)
  near(clock.time,600050)
  clock.tick(80000)
  assert.equal(clock.time,m.cues[3].start)
  assert.equal(clock.playing,false)
  clock.setReverse(true);clock.play();clock.tick(0);clock.tick(680)
  near(clock.time,600000)
  clock.setReverse(false);clock.seek(2000)
  assert.ok(clock.skipWait())
  assert.equal(clock.time,600000)
  assert.equal(clock.duration,total)
  assert.equal(m.estimate.pauses,1)
})

test('partial empty keeps the bottom group and its identity up to manual confirmation',()=>{
  const unit=primaryLabwareId=>({primaryLabwareId})
  const stock=[unit('one'),unit('two')]
  const def={parameters:{loadName:'box'},dimensions:{xDimension:118,yDimension:82,zDimension:41}}
  for(const extra of [{},{storedLabware:stock.slice(0,1)}]){
    const m=compile(load('flexStackerModuleV1','B3'),
      mod('flexStacker/setStoredLabware',{},{primaryLabwareDefinition:def,count:2,storedLabware:stock}),
      mod('flexStacker/empty',{strategy:'manualWithPause',count:1},{count:1,...extra}))
    const last=m.cues.at(-1)
    assert.equal(last.issue,undefined)
    const state=t=>m.modules.history('m').filter(k=>k.at<=t).at(-1)
    assert.equal(state(last.start).inventory.length,2)
    assert.equal(state(last.end).inventory.length,1)
    assert.equal(state(last.end).inventory[0].root,m.layout.wares.get('one').instance)
  }
})

test('preparation is per tool, occurs before the stroke, and is not duplicated',async()=>{
  const d=recordingData(await loadBuiltin('kapa'))
  const intro=d.commands.slice(0,19),stroke=d.commands[19],id=stroke.params.pipetteId
  const p={pipetteId:id}
  const reset=step('configureForVolume',p),prepare=step('prepareToAspirate',p)
  const m=makeRecording({...d,commands:[...intro,reset,stroke,reset,prepare,prepare,stroke]})
  const [,implicit,,explicit,early,after]=m.cues.slice(19)
  assert.equal(implicit.preparation,'implicit')
  const boundary=implicit.events.find(e=>e.kind==='prepare')
  assert.ok(boundary.at<implicit.stroke.start)
  assert.equal(explicit.preparation,'explicit')
  assert.equal(early.preparation,'already-ready')
  assert.equal(early.cost.start,early.cost.end)
  assert.equal(after.events.some(e=>e.kind==='prepare'),false)
  assert.equal(m.finish.retained,true)
  assert.equal(m.estimate.complete,false)
  const paired=compile(step('prepareToAspirate',{pipetteId:'l'}),step('configureForVolume',{pipetteId:'r'}),
    step('prepareToAspirate',{pipetteId:'l'}))
  assert.equal(paired.cues[2].preparation,'already-ready')
})

test('pressure action uses its recorded endpoint and is no longer a text-only marker',async()=>{
  const d=recordingData(await loadBuiltin('kapa'))
  const commands=d.commands.slice(0,21)
  commands[20]={...commands[20],commandType:'pressureDispense'}
  const m=makeRecording({...d,commands})
  const c=m.cues[20]
  assert.ok(c.stroke.start>c.start)
  assert.equal(c.segments.at(-1).kind,'dispense')
  assert.ok(c.segments.some(s=>s.kind==='xy'))
})

test('a bad interval is truncated without adopting an inferred end or changing earlier estimates',()=>{
  const m=compile(wait(1),step('createTimer',{time:Infinity},{task_id:'x'}),wait(2))
  assert.match(m.cues[1].issue,/#2/)
  assert.equal(m.duration,1000)
  assert.equal(m.estimate.duration,1000)
  assert.equal(m.finish,undefined)
})

test('partial recordings, explicit cleanup policies and clipped tails never acquire a stray home',()=>{
  for(const extra of [{postRunHardwareState:'disengageInPlace'},{status:'paused'},{status:'failed'},{errors:[{}]}]){
    const m=makeRecording({...extra,commands:[move]})
    assert.equal(m.finish,undefined)
    assert.equal(m.motion.sample(m.duration).pose.left,-65)
  }
  for(const wrapper of [{status:'stopped'},{runStatus:'canceled'},{errors:[{}]},{postRunHardwareState:'disengageInPlace'}]){
    const analysis={commands:[move],runStatus:'succeeded',errors:[],postRunHardwareState:'homeAndStayEngaged'}
    assert.equal(makeRecording({...wrapper,analysis}).finish,undefined)
  }
  assert.equal(makeRecording({status:'stopped',analysis:{commands:[move]}}).finish,undefined)
  const m=compile({...move,startedAt:'one',completedAt:'two'})
  assert.equal(m.cues[0].command.startedAt,'one')
  assert.equal(m.cues[0].command.completedAt,'two')
  assert.equal(m.cues[0].cost.basis,'model')
})

test('explicit homeAfter only retracts the named Z, including a rack return',async()=>{
  for(const [id,drop,side] of [['pierce',210,'right'],['kapa',35,'left']]){
    const data=recordingData(await loadBuiltin(id))
    const commands=data.commands.slice(0,drop)
    const end=homeAfter=>{
      const last=structuredClone(commands.at(-1))
      last.params.homeAfter=homeAfter
      const movie=makeRecording({...data,commands:[...commands.slice(0,-1),last]})
      assert.equal(movie.cues.at(-1).issue,undefined)
      return movie.motion.sample(movie.cues.at(-1).end).pose
    }
    const normal=end(undefined)
    assert.ok(normal[side]<0)
    assert.deepEqual(end(false),normal)
    assert.deepEqual(end(true),{...normal,[side]:0})
  }
})

test('record-only routes, aliases and unsupported routes retain their distinct contracts',()=>{
  const annotations=['savePosition','captureImage','getTipPresence','verifyTipPresence','createCSV',
    'csvWriteRow','unsafe/engageAxes','unsafe/updatePositionEstimators']
  const markers=['calibration/calibrateGripper','calibration/calibrateModule','calibration/calibratePipette',
    'calibration/moveToMaintenancePosition','unsafe/flexStacker/closeLatch','unsafe/flexStacker/openLatch',
    'unsafe/flexStacker/prepareShuttle']
  const movie=compile(move,...[...annotations,...markers,'pause'].map(k=>step(k)))
  for(const c of movie.cues.slice(1,-1)){
    assert.equal(c.issue,undefined)
    assert.equal(c.cost.unknown,true)
    assert.equal(c.cost.start,c.cost.end)
    assert.equal(movie.motion.sample(c.end).pose.left,-65)
    if(markers.includes(c.command.commandType))assert.equal(c.events.at(-1).kind,'record')
  }
  assert.equal(movie.cues.at(-1).pause,true)
  for(const k of ['magneticModule/engage','magneticModule/disengage','custom','sealPipetteToTip',
    'unsealPipetteFromTip','unsafe/placeLabware','unsafe/ungripLabware']){
    const m=compile(move,step(k),wait(2))
    assert.equal(m.cues.length,2)
    assert.ok(m.cues[1].issue)
    assert.equal(m.finish,undefined)
  }
})

test('vacuum, shaking, identification and status lights are separately addressable',()=>{
  const vacuum=['openVent','closeVent','startRunProfile','startSetVacuumPower','startSetVacuumPressure','stopVacuum']
  const m=compile(load('vacuumModuleV1','A3'),...vacuum.map((key,i)=>mod('vacuumModule/'+key,{},
    key.startsWith('start')?{taskId:'v'+i}:{})),tasks('v4'))
  assert.equal(m.cues.at(-1).issue,undefined)
  assert.deepEqual(m.cues.at(-1).wait.conflicts,['v4'])
  assert.deepEqual(m.modules.history('m').slice(-4).map(k=>k.pump),['profile','power','pressure','off'])
  const s=compile(load('heaterShakerModuleV1'),mod('identifyModule',{start:true}),
    step('setStatusBar',{animation:'confirm'}),mod('heaterShaker/setShakeSpeed',{rpm:100},{taskId:'s'}),tasks('s'))
  assert.equal(s.cues.at(-1).issue,undefined)
  assert.deepEqual(s.cues.at(-1).wait.producers,[3])
  assert.ok(s.modules.history('m').some(k=>k.identify))
  assert.ok(s.cues[2].end>s.cues[2].start)
})

test('low-frequency mount, probing, tracking and inventory routes replay on a copied layout',async()=>{
  const d=recordingData(await loadBuiltin('kapa'))
  const intro=d.commands.slice(0,19),pick=intro.at(-1).params
  const {pipetteId,labwareId,wellName}=d.commands[19].params
  const p={pipetteId,labwareId,wellName}
  const position={x:180,y:120,z:90}
  const loc={...p,trackFromLocation:{origin:'top'},trackToLocation:{origin:'center'}}
  const commands=[...intro,
    step('reloadLabware',{labwareId}),step('setTipState',{labwareId:pick.labwareId,tipWellState:'empty',wellNames:['A1']}),
    step('moveToCoordinates',{pipetteId},{position}),step('moveRelative',{pipetteId,axis:'x',distance:1}),
    step('retractAxis',{axis:'leftZ'}),step('robot/moveTo',{mount:'left'},{position}),
    step('robot/openGripperJaw'),step('robot/closeGripperJaw'),
    step('tryLiquidProbe',p,{position,z_position:null}),step('aspirateWhileTracking',loc),
    step('dispenseWhileTracking',loc),step('unsafe/blowOutInPlace',{pipetteId}),
    step('unsafe/dropTipInPlace',{pipetteId})]
  const m=makeRecording({...d,commands})
  assert.equal(m.cues.at(-1).issue,undefined)
  assert.equal(m.cues.length,commands.length)
  assert.equal(m.cues.filter(c=>c.segments.some(s=>s.kind==='tracking')).length,2)
  assert.equal(m.motion.sample(m.duration).tips.left,undefined)
})

test('manual stacker handoff after fill decrements the same inventory exactly once',()=>{
  const definition={dimensions:{xDimension:120,yDimension:79,zDimension:6}}
  const m=compile(load('flexStackerModuleV1','C3'),mod('flexStacker/setStoredLabware',{},
    {primaryLabwareDefinition:definition,count:0}),
    mod('flexStacker/fill',{strategy:'manualWithPause'},{addedLabware:[{primaryLabwareId:'one'}],count:1}),
    mod('unsafe/flexStacker/manualRetrieve',{},{labwareId:'one'}))
  assert.equal(m.cues.at(-1).issue,undefined)
  assert.equal(m.cues[2].pause,true)
  assert.equal(m.modules.sample(m.duration).modules.get('m').count,0)
  assert.equal(m.cues.at(-1).events.filter(e=>e.kind==='release').length,1)
})

test('timing comparison isolates signed drift, rejects mismatched logs and does not mutate playback',async()=>{
  const {compareTiming}=await import('../scripts/replay-timing-comparison.mjs')
  const {default:version}=await import('../src/flex/baseline.json',{with:{type:'json'}})
  const m=compile(wait(1),wait(2))
  const reference={robotSoftware:version.robotSoftwareVersion,sourceCommit:version.sourceCommit,
    excludesOperatorTime:true,finishMs:30,
    steps:[{id:'0',type:'waitForDuration',ms:1100},{id:'1',type:'waitForDuration',ms:1800}]}
  const result=compareTiming(m,reference)
  assert.deepEqual(result.steps,{n:2,biasMs:50,maeMs:150,p50Ms:100,p95Ms:200})
  assert.equal(result.totalErrorMs,70)
  assert.equal(result.maxDriftMs,100)
  assert.throws(()=>compareTiming(m,{...reference,sourceCommit:'other'}))
  assert.throws(()=>compareTiming(m,{...reference,steps:reference.steps.slice().reverse()}))
  assert.throws(()=>compareTiming(m,{...reference,excludesOperatorTime:false}))
  assert.equal(m.duration,3000)
})
