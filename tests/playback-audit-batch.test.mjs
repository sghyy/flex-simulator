import assert from 'node:assert/strict'
import test from 'node:test'
import { makeRecording } from '../src/flex/playback/timeline.ts'
import { audit, samples, summary } from '../scripts/audit-batch.mjs'
import { inspectTimeline, ownership } from '../scripts/audit-timeline.mjs'
import fixtures from './fixtures/analyses.json' with { type: 'json' }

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
  const groups=report.byGroup.synthetic
  assert.equal(Object.values(groups).reduce((a,b)=>a+b),synthetic.played)
  assert.equal(groups.unresolved,0)
  assert.ok(groups.metadata>0)
  assert.match(summary(report),/合成界面数据/)
})

test('duplicated display text is independently checked at each cue',()=>{
  const {data}=samples().find(c=>c.name==='repeated-localized-captions')
  const movie=makeRecording(data)
  const report=inspectTimeline(data,{},movie)
  assert.equal(report.evidence.metadata.comment,4)
  assert.equal(report.evidence.existing.waitForDuration,1)
  movie.cues[1].events[0]={...movie.cues[1].events[0],label:'stale text'}
  assert.throws(()=>inspectTimeline(data,{},movie),/#2 · 说明标记本地文本/)
})

test('CSV annotations retain metadata and never imply scene movement',()=>{
  const data=fixtures.cases.find(c=>c.name==='csv').analysis
  const movie=makeRecording(data)
  const report=inspectTimeline(data,{},movie)
  assert.deepEqual(report.evidence.metadata,{createCSV:1,csvWriteRow:3})
  assert.equal(report.evidence.display.home,1)
  const cue=movie.cues[1]
  cue.command={...cue.command,params:{...cue.command.params,fileName:'changed'}}
  assert.throws(()=>inspectTimeline(data,{},movie),/#2 · 元数据保留/)
  cue.command={...cue.command,params:data.commands[1].params}
  cue.end+=1
  assert.throws(()=>inspectTimeline(data,{},movie),/#2 · 展示时长/)
})

test('a display-only home pose is checked against zero, independently of repeatability',()=>{
  const data=fixtures.cases.find(c=>c.name==='display').analysis
  const movie=makeRecording(data)
  const sample=movie.motion.sample
  movie.motion.sample=ms=>{
    const frame=sample(ms)
    return ms===movie.cues[0].end?{...frame,pose:{...frame.pose,x:frame.pose.x+0.25}}:frame
  }
  assert.throws(()=>inspectTimeline(data,{},movie),/#1 · 归位显示终点/)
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

test('wrapped stop records compare the committed prefix with the same file-level metadata',()=>{
  const spec=samples().find(c=>c.name==='preserve-prefix')
  const wrapped={...spec.data,modules:[{id:'global',model:'temperatureModuleV2',location:{slotName:'A1'}}]}
  for(const key of ['data','analysis']){
    const report=inspectTimeline({[key]:wrapped},spec)
    assert.equal(report.stop.step,2)
    assert.equal(report.played,1)
  }
})

test('a frozen list of missing evidence detects changes in either direction',()=>{
  const {data}=samples().find(c=>c.name==='repeated-localized-captions')
  assert.throws(()=>inspectTimeline(data,{expectedUnresolved:[1]}),/缺少独立证据的步骤/)
  const report=inspectTimeline(data,{expectedUnresolved:[]})
  assert.deepEqual(report.unresolved,[])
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
