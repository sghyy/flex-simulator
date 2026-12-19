// Offline display records only. Each expected identity set below is independent
// of the playback projection. No analyzer, protocol source or device required.
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeRecording } from '../src/flex/playback/timeline.ts'
import { createMotionView } from '../src/flex/playback/motionView.ts'
import { BoxGeometry, Group, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three'
import hw from '../src/flex/data/hardware.ts'

const step=(commandType,params={},result={})=>({commandType,params,result})
const rack=(id,slotName)=>step('loadLabware',{loadName:'opentrons_flex_96_tiprack_200ul',location:{slotName}},
  {labwareId:id,definition:{parameters:{isTiprack:true},dimensions:{xDimension:127.75,yDimension:85.75,zDimension:99}}})
const layout=(configurationParams)=>step('configureNozzleLayout',{pipetteId:'p',configurationParams})
const partial=layout({style:'QUADRANT',primaryNozzle:'H1',frontRightNozzle:'H1',backLeftNozzle:'D1'})
const empty=(labwareId,wellNames)=>step('setTipState',{labwareId,wellNames,tipWellState:'empty'})
const take=wellName=>step('pickUpTip',{pipetteId:'p',labwareId:'source',wellName})
const back=(labwareId,wellName)=>step('dropTip',{pipetteId:'p',labwareId,wellName})
const release=step('dropTipInPlace',{pipetteId:'p'})
const movie=(...events)=>makeRecording({pipettes:[{id:'p',pipetteName:'p50_multi_flex',mount:'left'}],
  commands:[rack('source','D1'),rack('other','D2'),...events]})
const marker=(m,kind)=>m.cues.flatMap(c=>c.events).find(e=>e.kind===kind)
const codes=(m,kind)=>marker(m,kind).differences.map(d=>d.code).sort()
const ids=(frame)=>[...frame.inventory.values()].flat().concat(frame.tips.left?.matches.map(m=>m.entity)??[])
  .filter(Boolean).map(t=>t.id).sort()

test('anchor, group membership and identity stay separate when extra and missing cancel numerically',()=>{
  const m=movie(partial,empty('source',['A1','B1','D1']),take('H1'),back('source','H1'))
  assert.equal(m.cues.at(-1).issue,undefined)
  const at=marker(m,'attach').at, end=marker(m,'release').at
  const before=m.motion.sample(at-0.001),held=m.motion.sample(at),after=m.motion.sample(end)
  const tips=held.tips.left.matches
  assert.deepEqual(tips.map(t=>[t.name,t.appearance]),[
    ['C1','extra'],['D1','ghost'],['E1','normal'],['F1','normal'],['G1','normal'],['H1','normal']])
  assert.deepEqual(codes(m,'attach'),['tip-empty','tip-extra'])
  assert.equal(tips[0].entity.id,before.inventory.get('source')[2].id)
  assert.equal(tips[1].entity,undefined)
  assert.equal(after.inventory.get('source')[2].state,'used')
  assert.equal(after.inventory.get('source')[3],null)
  for(const frame of [after,held,m.motion.sample(end-0.001),m.motion.sample(at-0.001)]) {
    assert.deepEqual(ids(frame),ids(before))
    assert.equal(new Set(ids(frame)).size,ids(frame).length)
  }
})

test('empty and off-rack visuals do not change the motion reference, timing or place an invented item',()=>{
  const both=[partial,take('A1'),step('moveToCoordinates',{pipetteId:'p'},{position:{x:22,y:34,z:12}}),back('source','A1')]
  const m=movie(empty('source',['A1']),...both), normal=movie(empty('source',['B1']),...both)
  assert.equal(m.duration,normal.duration)
  assert.deepEqual(codes(m,'attach'),['tip-empty',...Array(4).fill('tip-outside')])
  assert.equal(m.motion.sample(m.duration).inventory.get('source')[0],null)
  assert.equal(m.motion.sample(marker(m,'attach').at).tips.left.matches.every(t=>!t.entity),true)
  for(const cue of m.cues)for(const t of [cue.start,(cue.start+cue.end)/2,cue.end]){
    const a=m.motion.sample(t),b=normal.motion.sample(t)
    assert.deepEqual(a.pose,b.pose)
    assert.deepEqual(a.tipReference,b.tipReference)
    assert.deepEqual(a.ejector,b.ejector)
  }
})

test('different rack, occupied return, and outside return never overwrite or shift a target',()=>{
  const m=movie(partial,empty('other',['A1']),take('H1'),back('other','B1'))
  const before=m.motion.sample(0),after=m.motion.sample(m.duration)
  assert.deepEqual(codes(m,'release'),['return-occupied',...Array(6).fill('return-outside')])
  assert.equal(after.inventory.get('other')[0].id,before.inventory.get('source')[6].id)
  assert.equal(after.inventory.get('other')[0].state,'used')
  assert.equal(after.inventory.get('other')[1],before.inventory.get('other')[1])
  assert.equal(after.tips.left,undefined)
  assert.equal(ids(after).length,184)
  assert.equal(m.motion.sample(marker(m,'release').at-1).tips.left.matches.filter(x=>x.appearance==='conflict').length,7)
})

test('a layout change cannot invent extra return items and a normal disposal never refills the rack',()=>{
  const m=movie(layout({style:'SINGLE',primaryNozzle:'H1'}),take('A1'),partial,back('source','A1'))
  assert.equal(m.motion.sample(m.duration).inventory.get('source')[0].id,m.motion.sample(0).inventory.get('source')[0].id)
  assert.equal(m.motion.sample(m.duration).inventory.get('source')[1].state,'clean')
  assert.equal(codes(m,'release').length,0)
  const disposed=movie(partial,take('H1'),release)
  assert.equal(disposed.motion.sample(disposed.duration).missing.get('source').size,8)
  assert.equal(disposed.motion.sample(disposed.duration).tipReference.left,undefined)
  const rejected=movie(layout({style:'unknown'}),take('A1'))
  assert.match(rejected.cues.at(-1).issue,/#3/)
  assert.equal(rejected.motion.sample(rejected.duration).missing.size,0)
})

test('projection draws ghost and inferred batches independently and restores original materials on seek',()=>{
  const m=movie(partial,empty('source',['D1']),take('H1'),release)
  const root=new Group(),installed=new Map(),anchors=new Map()
  const add=(parent,name)=>{const g=new Group();g.name=name;parent.add(g);return g}
  const x=add(add(root,'gantry'),'carriage')
  for(const slot of ['left','right','extension','D1','D2']) {
    const g=add(slot==='left'||slot==='right'?add(x,slot+'Lift'):slot==='extension'?x:root,slot)
    anchors.set(slot,g)
    const object=m.layout.assembly[slot]
    if(object)installed.set(object.id,add(g,object.part))
  }
  for(const o of m.layout.wares.values())if(!installed.has(o.instance))installed.set(o.instance,add(root,o.id))
  const source=installed.get(m.layout.wares.get('source').instance)
  const original=new MeshBasicMaterial(),geom=new BoxGeometry(1,1,1)
  const batch=new InstancedMesh(geom,original,96)
  batch.name='tips.plain-200ul'
  hw.seatsMm.forEach(([x,y,z],i)=>batch.setMatrixAt(i,new Matrix4().makeTranslation(x/1000,z/1000,-y/1000)))
  source.add(batch)
  const view=createMotionView({root,anchors,installed},m.layout,m.motion)
  for(const t of [marker(m,'attach').at,0,marker(m,'attach').at]) {
    view.apply(t)
    const group=root.getObjectByName('replay-tips')
    if(t===0){assert.equal(group,undefined);continue}
    assert.equal(group.getObjectByName('replay-tip-normal').material,original)
    assert.equal(group.getObjectByName('replay-tip-ghost').material.transparent,true)
    assert.equal(group.getObjectByName('replay-tip-extra').count,3)
    assert.equal(group.getObjectByName('replay-tip-ghost').count,1)
  }
  view.dispose()
  assert.equal(root.getObjectByName('replay-tips'),undefined)
  assert.equal(batch.material,original)
  assert.equal(original.transparent,false)
  geom.dispose();original.dispose();batch.dispose()
})
