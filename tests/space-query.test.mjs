import assert from 'node:assert/strict'
import test from 'node:test'
import {SceneController} from '../src/flex/runtime/scene.ts'
import {change,presets} from '../src/flex/runtime/assembly.ts'
import {makeRecording} from '../src/flex/playback/timeline.ts'

const step=(commandType,params={},result={})=>({commandType,params,result})
const dimensions={xDimension:110,yDimension:75,zDimension:12}
const plate=step('loadLabware',{loadName:'preview',location:{slotName:'D2'}},
  {labwareId:'x',definition:{dimensions,wells:{A1:{x:18,y:30,z:2,depth:10,shape:'circular',diameter:4}}}})
const move=(newLocation,strategy='manualMoveWithPause')=>step('moveLabware',{labwareId:'x',strategy,newLocation})

test('static inspection returns immutable snapshots in robot coordinates for each assembly',()=>{
  for(const name of Object.keys(presets)){
    const scene=new SceneController(change({},{kind:'preset',name}))
    const world=scene.inspection().space()
    // Tree traversal is parent-first, while registration follows slot order.
    assert.deepEqual(new Set(world.ids()),new Set(scene.devices.all.map(d=>d.id)))
    const tree=scene.devices.snapshot()
    assert.deepEqual(world.getAnchor('roof'),[0,0,0])
    for(const device of scene.devices.all){
      assert.equal(world.getInstance(device.id).part,device.part)
      assert.deepEqual(world.getWorldPose(device.id),tree.getWorldPose(device.id))
      for(const key of Object.keys(device.anchors))
        assert.deepEqual(world.getAnchor(device.id,key),tree.getAnchor(device.id+'/'+key))
    }
    const ids=world.ids()
    scene.devices.reconcile({})
    assert.deepEqual(world.ids(),ids)
    assert.deepEqual(scene.space().ids(),[])
    assert.throws(()=>world.ids().push('intruder'))
  }
})
test('spatial queries respect arrival, descendants, handoff, hidden state and rewind without exposing geometry',()=>{
  const movie=makeRecording({commands:[step('waitForResume'),plate,step('loadLid',{location:{labwareId:'x'},loadName:'cover'},
    {labwareId:'lid',definition:{dimensions}}),move({slotName:'B2'}),move('offDeck'),move({slotName:'C2'})]})
  assert.equal(movie.cues.at(-1).issue,undefined)
  assert.equal(movie.spaceAt(0).getInstance('x'),undefined)
  const time=movie.cues[3].start
  const first=movie.spaceAt(time)
  const [x,y,z]=first.getWorldPose('x')
  assert.deepEqual(first.getBounds('x').center,[x+55,y+37.5,z+6])
  assert.deepEqual(first.getWell('x','A1').top,[x+18,y+30,z+12])
  assert.deepEqual(first.getAnchor('x','grip'),first.getBounds('x').center)
  assert.equal(first.getWell('x','other'),undefined)
  assert.throws(()=>{ first.getInstance('x').position[0]=0 })
  assert.deepEqual(first.getChildren('x'),['lid'])
  const second=movie.spaceAt(time+600)
  assert.equal(second.getParent('x'),'B2')
  assert.deepEqual(second.getLocalPose('lid'),first.getLocalPose('lid'))
  const hidden=movie.spaceAt(movie.cues[5].start)
  assert.equal(hidden.getInstance('x').offDeck,true)
  assert.equal(hidden.getWell('x','A1'),undefined)
  assert.equal(hidden.getWorldPose('lid'),undefined)
  assert.equal(movie.spaceAt(movie.duration).getParent('x'),'C2')
  assert.deepEqual(first.getWorldPose('x'),movie.spaceAt(time).getWorldPose('x'))
})
test('held objects and their wells follow the moving gripper using the file identity',()=>{
  const m=makeRecording({commands:[plate,move({slotName:'C1'},'usingGripper')]})
  const carry=m.cues[1].segments.find(s=>s.kind==='carry')
  const middle=m.spaceAt((carry.start+carry.end)/2)
  assert.equal(middle.getParent('x'),'extension')
  assert.ok(middle.getInstance('x').held)
  assert.deepEqual(middle.getWell('x','A1').bottom,middle.getWorldPose('x').map((v,i)=>v+[18,30,2][i]))
  assert.ok(middle.getAnchor(m.hardwareId('extension'),'jawCenter'))
  assert.equal(m.spaceAt(m.duration).getParent('x'),'C1')
})
