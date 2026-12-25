import { createMotionView } from '../src/flex/playback/motionView.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Vector3 } from 'three'
import { makeRecording } from '../src/flex/playback/timeline.ts'
import { shuttleMs } from '../src/flex/playback/modules.ts'
import { buildLayout } from '../src/flex/playback/layout.ts'
import { createMotionTrack } from '../src/flex/playback/motion.ts'
import { leg, home } from '../src/flex/motion/gantry.ts'
import { jawCenterMm, plus } from '../src/flex/motion/gripper.ts'
import hw from '../src/flex/data/hardware.ts'

const step=(commandType,params={},result={})=>({commandType,params,result})
const at=(x,y,z,extra={},which='p')=>step('moveToCoordinates',{pipetteId:which,...extra},{position:{x,y,z}})
const single={id:'p',mount:'left',pipetteName:'p50_single_flex'}
const tool={pipettes:[single]}
const plate=(id='item',slot='D1',width=82)=>step('loadLabware',{location:{slotName:slot},loadName:'preview-object'},{
  labwareId:id,definition:{dimensions:{xDimension:118,yDimension:width,zDimension:48}}})
const transfer=(slot, strategy='usingGripper')=>step('moveLabware',{labwareId:'item',newLocation:{slotName:slot},strategy})
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,String(a)+' ≠ '+String(b))
function compile(commands,raw=tool){
  const layout=buildLayout(commands,raw)
  const track=createMotionTrack(layout)
  let t=0
  const cues=commands.map(c=>{
    const start=t
    t+=track.decode(c,t)??0
    const length=t-start
    t+=5
    return {start,length,at:u=>track.sample(start+length*u),end:track.sample(start+length)}
  })
  return {layout,track,cues}
}
function fixture(layout){
  const root=new Group(),anchors=new Map(),installed=new Map()
  const group=(parent,name)=>{const g=new Group();g.name=name;parent.add(g);return g}
  const y=group(root,'gantry'),x=group(y,'carriage')
  for(const s of ['left','right','extension','D1','D2','C2','D3']){
    const node=group(s==='extension'?x:['left','right'].includes(s)?group(x,s+'Lift'):root,s)
    const [a,b,c]=hw.mounts[s]
    node.position.set(a/1000,c/1000,-b/1000)
    anchors.set(s,node)
    const inst=layout.assembly[s]
    if(!inst)continue
    const model=group(node,inst.part)
    installed.set(inst.id,model)
    if(inst.part==='grip')for(const k of ['jawLeft','jawRight','zLift'])group(model,k)
    if(inst.part==='single50')group(model,'ejector1')
    if(inst.part==='reader')group(model,'mod-readerLid')
  }
  for(const w of layout.wares.values()) if(!installed.has(w.instance))
    installed.set(w.instance,group(anchors.get(w.slot)??root,w.id))
  return {root,installed,anchors}
}

test('recorded coordinates keep tool references through mixed move entrances, switching and partial home',()=>{
  const input={pipettes:[single,{...single,id:'r',mount:'right'}]}
  const {cues}=compile([at(180,210,103),
    step('robot/moveTo',{mount:'left'},{position:{x:250,y:150,z:126}}),
    at(310,215,110),at(180,210,103,{},'r'),step('home',{axes:['rightZ']}),step('home')],input)
  const [a,b,c,d,e,f]=cues
  near(a.end.pose.left,-147)
  near(a.end.pose.x,-275.7)
  near(a.end.pose.y,-201.3)
  const up=leg(a.end.pose,{...a.end.pose,left:-124},false)
  const first=b.at(up.duration/b.length)
  near(first.pose.left,-124)
  near(first.pose.x,a.end.pose.x)
  const cross=leg(b.end.pose,{...c.end.pose,left:b.end.pose.left},false)
  const turn=c.at(cross.duration/c.length)
  near(turn.pose.left,-124)
  near(turn.pose.x,c.end.pose.x)
  const switched=d.at(0.15)
  near(switched.pose.x,c.end.pose.x)
  assert.ok(switched.pose.left>c.end.pose.left)
  near(d.end.pose.right,-147)
  near(d.end.pose.left,0)
  near(d.end.pose.x,-329.7)
  near(e.end.pose.x,d.end.pose.x)
  near(e.end.pose.right,0)
  assert.deepEqual(f.end.pose,home)
})

test('horizontal axis maps are deck targets using left mount by default, not carriage coordinates',()=>{
  const {cues:[a,b]}=compile([step('robot/moveAxesTo',{axis_map:{x:210,y:170}}),
    step('robot/moveAxesRelative',{axis_map:{x:-20,y:30}})],{})
  near(a.end.pose.x,-253.7)
  near(a.end.pose.y,-263.3)
  near(b.end.pose.x,-273.7)
  near(b.end.pose.y,-233.3)
})

test('same object clearance, explicit direct movement and module-specific retractions stay distinct',()=>{
  const {cues:[,a,b,c,d,e]}=compile([plate(),at(20,29,22,{labwareId:'item',wellName:'AA'}),
    at(27,36,28,{labwareId:'item',wellName:'BB'}),at(31,39,20,{forceDirect:true}),
    step('heaterShaker/openLabwareLatch',{}, {pipetteRetracted:true}),step('thermocycler/openLid')])
  const midway=b.at(.5)
  near(midway.pose.left,48+5-250)
  const straight=c.at(.5)
  near(straight.pose.left,(b.end.pose.left+c.end.pose.left)/2)
  near(straight.pose.x,(b.end.pose.x+c.end.pose.x)/2)
  near(c.end.pose.y,d.end.pose.y)
  near(d.end.pose.left,0)
  assert.deepEqual(e.end.pose,home)
  assert.ok(a.length>0)
})

test('absolute GLB poses follow gripper ownership, then independently support backward seeks and a second transfer',()=>{
  const {track,layout,cues:[,a,b]}=compile([plate(),transfer('D2'),transfer('C2')],{})
  const machine=fixture(layout)
  const view=createMotionView(machine,layout,track)
  const item=layout.wares.get('item')
  const model=machine.installed.get(item.instance)
  const grab=machine.installed.get(layout.assembly.extension.id)
  const point=new Vector3()
  const held=Array.from({length:101},(_,i)=>i/100).filter(t=>a.at(t).objects.get('item').held)
  assert.ok(held.length>5)
  for(const [cue,u] of [[b,1],[a,held[4]],[a,0],[a,1],[b,.55],[b,1],[a,.38]]){
    const {pose,objects,jawWidthMm}=cue.at(u)
    const {position,slot,held}=objects.get('item')
    view.apply(cue.start+cue.length*u)
    assert.equal(model.parent,held?grab:machine.anchors.get(slot))
    model.getWorldPosition(point)
    near(point.x*1000,position[0]);near(point.y*1000,position[2]);near(-point.z*1000,position[1])
    const width=grab.getObjectByName('jawLeft').position.z-grab.getObjectByName('jawRight').position.z
    near(width*1000,jawWidthMm)
    if(held){
      near(jawWidthMm,82)
      const grip=plus(position,item.grip)
      jawCenterMm(pose).forEach((v,i)=>near(v,grip[i]))
    }
  }
  assert.deepEqual(b.end.objects.get('item').position,[164,107,0])
  view.dispose()
  assert.equal(model.parent,machine.anchors.get('D1'))
})

test('reader lid travels with the gripper and restores seat on rewind',()=>{
  const {track,layout,cues:[a,b]}=compile([
    step('absorbanceReader/openLid',{moduleId:'reader'}),
    step('absorbanceReader/closeLid',{moduleId:'reader'})],
    {modules:[{id:'reader',model:'absorbanceReaderV1',location:{slotName:'D3'}}]})
  const machine=fixture(layout)
  const view=createMotionView(machine,layout,track)
  const lid=machine.installed.get(layout.assembly.D3.id).getObjectByName('mod-readerLid')
  assert.notDeepEqual(a.end.readers.get('reader'),b.end.readers.get('reader'))
  for(const [cue,t] of [[a,1],[b,.5],[b,1],[a,.5],[a,0]]){
    view.apply(cue.start+cue.length*t)
    const [x,y,z]=cue.at(t).readers.get('reader')
    near(lid.position.x*1000,x);near(lid.position.y*1000,z);near(-lid.position.z*1000,y)
  }
  view.dispose()
})

test('instanced shell seating, ejector and vacancies rewind together without replacing the rack',()=>{
  const rack=step('loadLabware',{location:{slotName:'D1'},loadName:'opentrons_flex_96_tiprack_200ul'},{
    labwareId:'displayRack',definition:{parameters:{isTiprack:true},
      dimensions:{xDimension:127.75,yDimension:85.75,zDimension:99}}})
  const {layout,track,cues:[,pickup,drop]}=compile([rack,
    step('pickUpTip',{pipetteId:'p',labwareId:'displayRack',wellName:'A1'}),
    step('dropTipInPlace',{pipetteId:'p'})])
  const post=compile([rack,step('pickUpTip',{pipetteId:'p',labwareId:'displayRack',wellName:'A1'}),
    at(95,85,120),step('dropTipInPlace',{pipetteId:'p',homeAfter:true}),
    step('home',{skipIfMountPositionOk:'left'}),step('home')]).cues
  assert.notEqual(post[2].end.pose.left,0)
  assert.deepEqual(post[3].end.pose,{...post[2].end.pose,left:0})
  assert.deepEqual(post[4].end.pose,post[3].end.pose)
  assert.deepEqual(post[5].end.pose,home)
  const machine=fixture(layout)
  const owner=machine.installed.get(layout.assembly.left.id)
  const source=machine.installed.get(layout.wares.get('displayRack').instance)
  const mesh=new InstancedMesh(new BoxGeometry(.003,.01,.003),new MeshBasicMaterial(),96)
  mesh.name='tips.plain-200ul'
  hw.seatsMm.forEach(([x,y,z],i)=>mesh.setMatrixAt(i,new Matrix4().makeTranslation(x/1000,z/1000,-y/1000)))
  source.add(mesh)
  const view=createMotionView(machine,layout,track)
  const ejector=owner.getObjectByName('ejector1')
  const m=new Matrix4()
  function check(time,held,empty,rise){
    view.apply(time)
    mesh.getMatrixAt(0,m)
    near(m.determinant(),empty?0:1)
    mesh.getMatrixAt(1,m)
    near(m.determinant(),1)
    const tip=owner.getObjectByName('replay-tips')
    assert.equal(!!tip,held)
    if(tip)assert.equal(tip.children[0].count,1)
    near(ejector.position.y*1000,rise)
  }
  for(let replay=0;replay<2;replay++){
    check(pickup.start+pickup.length,true,true,3.7)
    check(drop.start+drop.length,false,true,0)
    check(pickup.start,false,false,0)
  }
  check(pickup.start+pickup.length,true,true,3.7)
  view.dispose()
  assert.equal(owner.getObjectByName('replay-tips'),undefined)
  near(ejector.position.y,0)
  mesh.getMatrixAt(0,m)
  near(m.determinant(),1)
  mesh.dispose()
  mesh.geometry.dispose()
  mesh.material.dispose()
})

test('stacker payload, nested cover and gripper share one absolute timeline with the shuttle',()=>{
  const id={moduleId:'tower'}
  const shape=(name,zDimension)=>({parameters:{loadName:name},dimensions:{xDimension:118,yDimension:82,zDimension}})
  const carrier={primaryLabwareId:'item',lidLabwareId:'cover'}
  const {layout,motion,cues,duration}=makeRecording({commands:[
    step('loadModule',{location:{slotName:'D4'},model:'flexStackerModuleV1'},id),
    step('flexStacker/setStoredLabware',id,{
      primaryLabwareDefinition:shape('object',20),lidLabwareDefinition:shape('cover',4),storedLabware:[carrier]}),
    step('flexStacker/retrieve',id,{labwareId:'item',lidId:'cover'}),
    transfer('D2'),transfer('D4'),
    step('flexStacker/store',id,carrier),
  ]})
  assert.equal(cues.length,6,cues.at(-1)?.issue)
  assert.equal(cues.at(-1).issue,undefined)
  const [,,out,a,b,into]=cues
  near(out.end-out.start,shuttleMs)
  near(into.end-into.start,shuttleMs)
  const machine=fixture(layout)
  const view=createMotionView(machine,layout,motion)
  const item=machine.installed.get(layout.wares.get('item').instance)
  const cover=machine.installed.get(layout.wares.get('cover').instance)
  const tower=machine.installed.get(layout.assembly.D3.id)
  const point=new Vector3()
  for(const t of [0,out.end-1,a.start+200,(a.start+a.end)/2,b.start,b.end,into.end-1,duration,0,b.end]){
    const {objects}=motion.sample(t)
    const visible=t>=out.start && t<into.end
    view.apply(t)
    assert.equal(item.visible,visible)
    assert.equal(cover.visible,visible)
    assert.equal(cover.parent,item)
    for(const [node,key] of [[item,'item'],[cover,'cover']]){
      const state=objects.get(key)
      if(state.parentId==='tower')assert.equal(node.parent,tower)
      assert.equal(!state.offDeck,visible)
      node.getWorldPosition(point)
      const [x,y,z]=state.position
      near(point.x*1000,x);near(-point.z*1000,y);near(point.y*1000,z)
    }
    near(cover.position.y*1000,20)
  }
  view.dispose()
})

test('jumping to an exact ownership marker uses the new parent even late in a long recording',()=>{
  const commands=[plate(),step('waitForDuration',{seconds:1024.501}),
    ...Array.from({length:20},(_,i)=>transfer(i%2?'D1':'D2'))]
  const recording=makeRecording({commands})
  const events=recording.cues.flatMap(c=>c.events).filter(e=>e.kind==='attach'||e.kind==='release')
  assert.equal(events.length,40)
  for (const {at,kind} of events.reverse()) {
    const expected=kind==='attach'
    const held=ms=>recording.instances(ms).getParent('item')==='extension'
    assert.equal(held(at+0.001),expected)
    assert.equal(held(at),expected)
    assert.equal(held(at-0.001),!expected)
    assert.equal(held(at),expected)
  }
})
