import test from 'node:test'
import assert from 'node:assert/strict'
import {makeRecording} from '../src/flex/playback/timeline.ts'

const row=(commandType,params={},result={})=>({commandType,params,result,status:'succeeded'})
const note=row('comment',{message:'valid'})
const shape={dimensions:{xDimension:100,yDimension:70,zDimension:15}}
const item=(labwareId,slotName)=>row('loadLabware',{location:{slotName},loadName:'display'},{labwareId,definition:shape})
const move=(slotName,result)=>row('moveLabware',{labwareId:'x',newLocation:{slotName},strategy:'manualMoveWithPause'},result)
const at=addressableAreaName=>[{kind:'onAddressableArea',addressableAreaName}]
const x=item('x','C2')
const stop=(prefix,bad,...rest)=>{
  const m=makeRecording({commands:[...prefix,bad,...rest]})
  const last=m.cues.at(-1)
  assert.ok(last.issue,last.command.commandType+' accepted')
  assert.equal(last.command.index,prefix.length)
  assert.equal(last.start,last.end)
  assert.equal(last.end,m.duration)
  assert.equal(last.pause,false)
  assert.deepEqual(last.events,[])
  assert.deepEqual(last.segments,[])
  assert.equal(m.count,prefix.length+1+rest.length)
  return m
}

test('broken opening declarations preserve the first valid display and never import future objects',()=>{
  for(const bad of [item('y','C2'),item('x','D1'),item('y','Z1'),
    {...item('y','D2'),result:{labwareId:'y'}},null,
    {...item('y','D2'),result:{...item('y','D2').result,locationSequence:at('C2')}}]){
    const m=stop([x],bad,item('later','A2'))
    assert.deepEqual([...m.layout.initial.keys()],['x'])
    assert.deepEqual([...m.layout.wares.keys()],['x'])
    assert.equal(m.instances(m.duration).getParent('x'),'C2')
  }
})

test('a contradictory observed source or destination never publishes a partial handoff',()=>{
  for(const bad of [
    move('B2',{originLocationSequence:at('A2')}),
    move('B2',{immediateDestinationLocationSequence:at('A2')}),
    move('B2',{originLocationSequence:[{kind:'onModule',moduleId:'other'}]}),
    move('D1'),{...move('B2'),params:{...move('B2').params,strategy:undefined}},
    {...move('B2'),params:{...move('B2').params,pickUpOffset:{x:0,y:0,z:'0'}}}
  ]){
    const m=stop([x,item('other','D1'),move('A3')],bad,item('unseen','B3'))
    assert.equal(m.instances(m.duration).getParent('x'),'A3')
    assert.equal(m.motion.sample(m.duration).handoff,undefined)
    assert.ok(!m.layout.wares.has('unseen'))
    assert.ok(!m.layout.assembly.extension)
  }
  const ok=makeRecording({commands:[x,move('A3',{originLocationSequence:at('C2'),
    immediateDestinationLocationSequence:at('A3'),eventualDestinationLocationSequence:at('A1')})]})
  assert.equal(ok.instances(ok.duration).getParent('x'),'A3')
})

test('later declarations cannot repair a reference or leak their hardware into the playable prefix',()=>{
  const late=row('loadLiquid',{labwareId:'future',liquidId:'label',volumeByWell:{A1:1}})
  const m=stop([note],late,item('future','B2'),row('loadModule',{model:'temperatureModuleV2',location:{slotName:'B1'}},{moduleId:'m'}))
  assert.equal(m.layout.initial.size,0)
  assert.equal(m.layout.modules.size,0)
  stop([x],row('moveToWell',{wellName:'A1'},{position:{x:1,y:2,z:3}}))
  stop([x],row('loadLiquid',{labwareId:'x',liquidId:'label',volumeByWell:{A1:-1}}))
  stop([x],row('comment',[]))
})

test('a missing automatic transfer is detected at the first contradictory record without keeping its hardware',()=>{
  const bad=row('moveLabware',{...move('D2').params,strategy:'usingGripper'},{originLocationSequence:at('B2')})
  const m=stop([x,note],bad)
  assert.match(m.cues.at(-1).issue,/C2.*B2/)
  assert.equal(m.instances(m.duration).getParent('x'),'C2')
  assert.equal(m.layout.assembly.extension,undefined)
  assert.equal(m.duration,makeRecording({commands:[x,note]}).duration)
})
