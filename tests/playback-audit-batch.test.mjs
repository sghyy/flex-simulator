import assert from 'node:assert/strict'
import test from 'node:test'
import { makeRecording } from '../src/flex/playback/timeline.ts'
import { audit, samples, summary } from '../scripts/audit-batch.mjs'
import { inspectTimeline, ownership } from '../scripts/audit-timeline.mjs'

test('ownership counts IDs, excludes ghosts and rejects double claims or stale slots',()=>{
  const matches=[
    {name:'one',appearance:'extra',entity:{id:'carried'}},
    {name:'two',appearance:'ghost'},
    {name:'three',appearance:'conflict',entity:{id:'blocked'}},
  ]
  const snapshot={
    inventory:new Map([['a',[{id:'resident',state:'clean'},null]]]),
    missing:new Map([['a',new Set([1])]]),
    tips:{left:{matches}},
  }
  assert.deepEqual([...ownership(snapshot).keys()],['resident','carried','blocked'])
  matches[1].entity={id:'ghost'}
  assert.throws(()=>ownership(snapshot),/虚影占用了实体/)
  delete matches[1].entity
  snapshot.tips.right={matches:[matches[0]]}
  assert.throws(()=>ownership(snapshot),/重复的实体/)
  delete snapshot.tips.right
  snapshot.missing.clear()
  assert.throws(()=>ownership(snapshot),/空位与实体状态不符/)
})

test('offline batch audit keeps expected stops and long seek checks separate',()=>{
  const report=audit()
  assert.deepEqual(report.failures,[])
  const {synthetic}=report.totals
  assert.equal(synthetic.stops,1)
  assert.equal(synthetic.rewinds,2*synthetic.frames)
  assert.ok(synthetic.pauses>1)
  assert.ok(synthetic.moduleStates>=5)
  assert.ok(synthetic.lights>2)
  assert.deepEqual(Object.keys(report.commands),[])
  assert.match(summary(report),/合成界面数据/)
})

test('independent parent and pose expectations catch one bad field at the named cue',()=>{
  const spec=samples().find(c=>c.name==='nested-objects')
  const child=spec.objects[1]
  const movie=makeRecording(spec.data)
  child.parent='wrong'
  assert.throws(()=>inspectTimeline(spec.data,spec,movie),/#3 · 独立预期父级/)
  child.parent='base'
  child.position[0]+=0.01
  assert.throws(()=>inspectTimeline(spec.data,spec,movie),/#3 · 独立预期位置/)
})

test('repeatable but wrong display output is rejected by the independent source check',()=>{
  const {data}=samples().find(c=>c.name==='lighting-clock')
  const movie=makeRecording(data)
  const sample=movie.modules.sample
  movie.modules.sample=time=>({...sample(time),railLights:true})
  assert.throws(()=>inspectTimeline(data,{},movie),/#1 · 灯光开始/)
})

test('a failed step cannot leak module changes into the last valid frame',()=>{
  const spec=samples().find(c=>c.name==='preserve-prefix')
  const movie=makeRecording(spec.data)
  const sample=movie.modules.sample
  movie.modules.sample=time=>time<movie.duration?sample(time):{...sample(time),railLights:true}
  assert.throws(()=>inspectTimeline(spec.data,spec,movie),/#2 · 失败后状态回滚/)
})

test('an absent expected difference is reported at its original step',()=>{
  const {data}=samples().find(c=>c.name==='nested-objects')
  assert.throws(()=>inspectTimeline(data,{expectedDifferences:[[2,'carry.grip-miss']]}),/#2 · 差异事件与步骤/)
})

test('inventory and rendering caches are independent between reverse and forward passes',()=>{
  const {data}=samples().find(c=>c.name==='nested-objects')
  const movie=makeRecording(data)
  const sample=movie.motion.sample
  let pass=0
  movie.motion.sample=time=>{
    if(time===movie.duration)pass++
    return pass>1?{...sample(time),inventory:new Map([['unexpected',[]]])}:sample(time)
  }
  assert.throws(()=>inspectTimeline(data,{},movie),/乱序采样/)
})
