import assert from 'node:assert/strict'
import test from 'node:test'
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { makeRecording } from '../src/flex/playback/timeline.ts'
import { createMotionView } from '../src/flex/playback/motionView.ts'
import { gripContact } from '../src/flex/motion/carryDifference.ts'

// Display records and independent local coordinates, no device driver or canvas.
const model = 'opentrons_tough_pcr_auto_sealing_lid'
const definition = {
  namespace:'opentrons', version:2, gripHeightFromLabwareBottom:7.91,
  dimensions:{xDimension:127.7, yDimension:85.48, zDimension:12.8},
}
const load=(id='object',location={slotName:'D1'},shape=definition)=>({
  commandType:'loadLabware',params:{loadName:model,location},result:{labwareId:id,definition:shape},
})
const move=(pick=0,drop=0,newLocation={slotName:'C1'})=>({
  commandType:'moveLabware',result:{},params:{
    strategy:'usingGripper',labwareId:'object',newLocation,
    pickUpOffset:typeof pick==='number'?{x:0,y:0,z:pick}:pick,
    dropOffset:typeof drop==='number'?{x:0,y:0,z:drop}:drop,
  },
})
const make=(...commands)=>{
  const rec=makeRecording({commands})
  assert.equal(rec.cues.at(-1).issue,undefined)
  return rec
}
const markers=rec=>rec.cues.flatMap(c=>c.events).filter(e=>['attach','release'].includes(e.kind))
const codes=rec=>markers(rec).flatMap(e=>e.differences??[]).map(x=>x.code)
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b)
const vector=(a,b)=>a.forEach((v,i)=>near(v,b[i]))

test('matching GLB and generated thin covers have identical definition-based width, height and travel',()=>{
  const original=make(load(),move())
  const generated=make(load('object',undefined,{...definition,namespace:'custom'}),move())
  assert.equal(original.layout.wares.get('object').part,model)
  assert.equal(generated.layout.wares.get('object').part,undefined)
  for(const rec of [original,generated]){
    const item=rec.layout.wares.get('object')
    assert.deepEqual(item.grip,[63.85,42.74,7.91])
    assert.equal(item.width,85.48)
    assert.equal(rec.motion.sample(markers(rec)[0].at).jawWidthMm,85.48)
    assert.deepEqual(codes(rec),[])
  }
  assert.deepEqual(markers(original),markers(generated))
})

test('definition faces include tangency, partial overhang and both sides, inferred heights are not evidence',()=>{
  const {wares}=make(load()).layout
  const item=wares.get('object')
  assert.equal(gripContact(item,[63.85,42.74,14.3]),'contact')
  assert.equal(gripContact(item,[63.85,42.74,14.301]),'miss')
  assert.equal(gripContact(item,[-14,42.74,7]),'contact')
  assert.equal(gripContact(item,[143,42.74,7]),'miss')
  assert.equal(gripContact(item,[63.85,42.75,7]),'miss')
  assert.equal(gripContact(item,[63.85,42.73,7]),'miss')
  const estimated=make(load('object',undefined,{dimensions:definition.dimensions}),move(20,20))
  assert.equal(gripContact(estimated.layout.wares.get('object'),[63.85,42.74,26]),'unknown')
  assert.deepEqual(codes(estimated),[])
  const shifted=make(load('object',undefined,{
    extents:{total:{backLeftBottom:{x:-20,y:40,z:-2},frontRightTop:{x:100,y:-46,z:10}}},
    gripHeightFromLabwareBottom:7,
  }))
  assert.deepEqual(shifted.layout.wares.get('object').grip,[40,-3,5])
})

test('release deltas use the same object point in 3D and snap to the recorded support at the marker',()=>{
  const below=make(load(),move(0,1.999))
  const edge=make(load(),move(0,2))
  const equalOffsets=make(load(),move(3,3))
  for(const rec of [below,edge,equalOffsets])assert.deepEqual(codes(rec),[])
  const rec=make(load(),move(0,{x:1.2,y:0,z:1.601}))
  assert.deepEqual(codes(rec),['carry.placement'])
  const [attach,release]=markers(rec)
  assert.equal(rec.motion.sample(attach.at).carryPreview,undefined)
  const before=rec.motion.sample(release.at-0.001)
  const after=rec.motion.sample(release.at)
  assert.equal(before.objects.get('object').held,true)
  vector(before.objects.get('object').position,[1.2,107,1.601])
  vector(after.objects.get('object').position,[0,107,0])
  vector(after.carryPreview.wire,[1.2,107,1.601])
  assert.equal(after.carryPreview.showTarget,true)
  assert.equal(rec.instances(release.at).getParent('object'),'C1')
  assert.equal(rec.motion.sample(rec.duration).carryPreview,undefined)
})

test('absent source contact shows an offset outline and no false release or off-deck warnings',()=>{
  const rec=make(load(),move(20))
  assert.deepEqual(codes(rec),['carry.grip-miss'])
  const [attach,release]=markers(rec)
  const preview=rec.motion.sample(attach.at).carryPreview
  vector(preview.preview.source,[0,0,0])
  vector(preview.wire,[0,0,20])
  assert.equal(rec.motion.sample(release.at).carryPreview,undefined)
  const removal=make(load(),move(0,20,'wasteChuteLocation'))
  assert.deepEqual(codes(removal),[])
  assert.equal(removal.motion.sample(removal.duration).objects.get('object').offDeck,true)
})

test('nested children stay on the same branch on exact, repeated and reverse seeks',()=>{
  const rec=make(load(),load('child',{labwareId:'object'}),load('base',{slotName:'C1'}),
    {commandType:'waitForDuration',params:{seconds:1024.501},result:{}},
    move(20,9,{labwareId:'base'}),move(0,0,{slotName:'D1'}))
  assert.deepEqual(codes(rec),['carry.grip-miss','carry.placement'])
  const [attach,release,attach2,release2]=markers(rec)
  for(const e of [release2,attach,release,attach2,attach,release2]){
    const before=rec.instances(e.at-0.001)
    const exact=rec.instances(e.at)
    assert.equal(before.getParent('object')==='extension',e.kind==='release')
    assert.equal(exact.getParent('object')==='extension',e.kind==='attach')
    assert.equal(exact.getParent('child'),'object')
    vector(exact.getLocalPose('child'),[0,0,12.8])
  }
  assert.equal(rec.instances(release.at).getParent('object'),'base')
  vector(rec.instances(release.at).getLocalPose('object'),[0,0,12.8])
  vector(rec.motion.sample(release.at).carryPreview.wire,[0,107,21.8])
  assert.equal(rec.motion.sample(release2.at).carryPreview,undefined)
})

function fixture(layout){
  const root=new Group(),anchors=new Map(),installed=new Map()
  root.rotation.y=1.3
  root.position.set(3,0.6,-4)
  function group(parent,name){
    const child=new Group()
    child.name=name
    parent.add(child)
    return child
  }
  const carriage=group(group(root,'gantry'),'carriage')
  for(const key of ['left','right','extension','D1','C1']){
    const owner=['left','right'].includes(key)?group(carriage,key+'Lift'):key==='extension'?carriage:root
    anchors.set(key,group(owner,key))
  }
  const gripper=group(anchors.get('extension'),'grip')
  installed.set(layout.assembly.extension.id,gripper)
  for(const part of ['jawLeft','jawRight','zLift'])group(gripper,part)
  for(const w of layout.wares.values())installed.set(w.instance,group(root,w.id))
  return {root,anchors,installed}
}

test('projections preserve transforms, shared materials and identity, releasing only transient resources',()=>{
  const rec=make(load(),load('child',{labwareId:'object'}),move(20,9))
  const machine=fixture(rec.layout)
  const {root,installed}=machine
  const meshOf=id=>installed.get(rec.layout.wares.get(id).instance)
  const material=new MeshBasicMaterial(),geometry=new BoxGeometry()
  const body=new Mesh(geometry,material),child=new InstancedMesh(geometry,material,1)
  let sharedDisposed=0, transientDisposed=0
  for(const item of [material,geometry,child])item.addEventListener('dispose',()=>sharedDisposed++)
  meshOf('object').add(body)
  meshOf('child').add(child)
  const view=createMotionView(machine,rec.layout,rec.motion)
  const [a,b]=markers(rec)
  for(const t of [a.at,b.at,a.at,b.at]){
    view.apply(t)
    const ghost=root.getObjectByName('carry-outline')
    assert.equal(ghost.children.length,2)
    assert.equal(ghost.children[0].material.wireframe,true)
    assert.equal(root.getObjectByName('carry-target').visible,t===b.at)
    assert.equal(body.material,material)
    assert.equal(body.visible,false)
    assert.equal(child.visible,false)
    const local=root.worldToLocal(ghost.children[1].getWorldPosition(new Vector3()))
    near(local.y*1000,(t===b.at?9:20)+12.8)
    assert.equal(installed.size,3)
  }
  const outline=root.getObjectByName('carry-outline')
  outline.children[0].material.addEventListener('dispose',()=>transientDisposed++)
  outline.children[1].addEventListener('dispose',()=>transientDisposed++)
  view.apply(0)
  assert.equal(transientDisposed,2)
  assert.equal(body.visible,true)
  view.apply(b.at)
  view.dispose()
  assert.equal(body.visible,true)
  assert.equal(child.visible,true)
  assert.equal(root.getObjectByName('carry-outline'),undefined)
  assert.equal(root.getObjectByName('carry-source'),undefined)
  assert.equal(root.getObjectByName('carry-target'),undefined)
  assert.equal(sharedDisposed,0)
  child.dispose()
  geometry.dispose()
  material.dispose()
})
