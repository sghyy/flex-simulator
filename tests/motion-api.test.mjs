import test from 'node:test'
import assert from 'node:assert/strict'
import { InstanceTree } from '../src/flex/runtime/instances.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { change, presets } from '../src/flex/runtime/assembly.ts'
import { pose, orbitAt } from '../src/flex/motion/modules.ts'
import { home, leg } from '../src/flex/motion/gantry.ts'
import { doorMotion, jointMotion, lighting } from '../src/flex/motion/controls.ts'
import { sequence, together } from '../src/flex/timeline/clip.ts'
import { makeRecording } from '../src/flex/playback/timeline.ts'

const event=(commandType,params={},result={})=>({commandType,params,result,status:'succeeded'})
const at=(position,parentId)=>({position,parentId,offDeck:false})
const eq=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b)

test('mount tree keeps the branch rigid while changing parents or leaving the scene',()=>{
  const base=new InstanceTree(new Map(),new Map([['slot',[4,5,6]]]))
    .attach('base',{...at([5,6,7]),slot:'slot'}).attach('child',at([7,8,9],'base'))
  assert.deepEqual(base.getLocalPose('base'),[1,1,1])
  const held=base.reparent('base',{held:true,offDeck:false})
  assert.equal(held.getParent('base'),'extension')
  assert.deepEqual(held.getWorldPose('base'),base.getWorldPose('base'))
  const end=held.reparent('base',at([10,10,10])).detach('base')
  assert.deepEqual(end.getChildren('base'),['child'])
  assert.deepEqual(end.getWorldPose('child'),[12,12,12])
  assert.equal(end.getInstance('child').offDeck,true)
  assert.equal(end.setVisibility('base',true).getInstance('child').offDeck,false)
  assert.deepEqual(base.getWorldPose('child'),[7,8,9])
  assert.throws(()=>base.reparent('base',at([0,0,0],'child')),/Cyclic/)
  assert.throws(()=>base.attach('base',at([0,0,0])),/Duplicate/)
})

test('every preset including roof and combined carriers resolves through a single query',()=>{
  for (const name of Object.keys(presets)){
    const d=new Devices()
    d.reconcile(change({},{kind:'preset',name}))
    const tree=d.snapshot()
    assert.equal(tree.snapshot().size,d.all.length)
    for(const obj of d.all){
      assert.ok(tree.getWorldPose(obj.id).every(Number.isFinite))
      assert.equal(tree.getParent(obj.id),obj.assemblyParent.id??obj.mount)
    }
    assert.deepEqual(tree.getAnchor('roof'),[0,0,0])
    const moved=d.snapshot({...home,x:5,y:7,left:-12})
    const shift=key=>moved.getAnchor(key).map((v,i)=>v-tree.getAnchor(key)[i])
    assert.deepEqual(shift('gantry'),[0,7,0])
    assert.deepEqual(shift('carriage'),[5,7,0])
    assert.deepEqual(shift('left'),[5,7,-12])
  }
})

test('recorded speed caps both pure vertical and horizontal visual paths',()=>{
  const vertical={...home,left:-100}, horizontal={...home,x:-100}
  eq(leg(home,vertical,false).duration,1000*(1+100/150))
  eq(leg(home,vertical,false,50).duration,1000*(2+50/150))
  eq(leg(home,horizontal,false,50).duration,1000*(2+50/800))
})

test('motion sequences offset events and parallel clips hold the shorter end pose',()=>{
  const a=jointMotion(false,0,1), b=jointMotion(false,1,0)
  const cycle=sequence(a,b)
  assert.equal(cycle.events[1].at,cycle.duration)
  assert.equal(cycle.sample(a.duration),1)
  assert.equal(cycle.sample(cycle.duration),0)
  const motion=together(cycle,lighting(true),(joint,light)=>({joint,light}))
  assert.equal(motion.duration,cycle.duration)
  assert.deepEqual(motion.sample(1e6),motion.endState)
  assert.deepEqual(motion.sample(a.duration),{joint:1,light:true})
  assert.equal(doorMotion(1,1).sample(0),1)
})

test('recorded hardware and sampled children share IDs and arrival times across seeks',()=>{
  const recording=makeRecording({commands:[
    event('loadModule',{location:{slotName:'B1'},model:'temperatureModuleV2'},{moduleId:'module'}),
    event('waitForResume'),
    event('loadLabware',{location:{moduleId:'module'},loadName:'prop'},
      {labwareId:'box',definition:{dimensions:{xDimension:110,yDimension:75,zDimension:12}}}),
    event('moveLabware',{labwareId:'box',newLocation:'offDeck',strategy:'manualMoveWithPause'}),
  ]})
  assert.ok(!recording.cues.at(-1).issue,recording.cues.at(-1).issue)
  const start=recording.cues[2].start
  assert.equal(recording.instances(recording.duration).getInstance('box').offDeck,true)
  const tree=recording.instances(start)
  assert.deepEqual(tree.getChildren('module'),['box'])
  assert.equal(tree.getParent('module'),'B1')
  assert.equal(recording.instances(start-1).getInstance('box'),undefined)
  assert.deepEqual(recording.instances(start).getWorldPose('box'),tree.getWorldPose('box'))
})

test('missing later geometry stops only at its own cue, failed actions cannot leave new poses',()=>{
  const missing=event('loadLabware',{loadName:'missing',location:{slotName:'D1'}},{labwareId:'bad'})
  const recording=makeRecording({commands:[event('waitForDuration',{seconds:2}),missing,event('home')]})
  assert.match(recording.cues.at(-1).issue,/#2 .*missing/)
  assert.equal(recording.duration,2000)
  assert.equal(recording.instances(3000).getInstance('bad'),undefined)
  assert.throws(()=>makeRecording({commands:[missing]}),/missing/)
  const next=makeRecording({commands:[
    event('robot/moveAxesRelative',{axis_map:{x:-55}}),
    event('thermocycler/openLid',{moduleId:'absent'})
  ]})
  assert.match(next.cues.at(-1).issue,/#2 /)
  assert.equal(next.duration,next.cues[0].end)
  assert.equal(next.motion.sample(next.duration+1e4).pose.x,-55)
  assert.deepEqual(next.cues[1].events,[])
})

test('fractional module origins settle completely at the published end marker',()=>{
  const shuttle={at:54.13819286256644,duration:4042,instance:'carrier',reverse:false}
  const key={at:shuttle.at,shuttle}
  assert.equal(pose(key,shuttle.at+4042-0.001).carrier,'carrier')
  assert.equal(pose(key,shuttle.at+4042).carrier,undefined)
  const joint={at:2046.3933181473044,motion:jointMotion(false,0,1)}
  assert.equal(pose({at:joint.at,joint},joint.at+joint.motion.duration).opening,1)
  const orbit={at:162.87015945330296,turns:1,rpm:300,stop:350}
  assert.equal(orbitAt(orbit,orbit.at+orbit.stop).rpm,0)
})
