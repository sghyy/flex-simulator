import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { prepareAnalysis, readAnalysis } from '../src/flex/commands/analysis.ts'
import source from './reference/analyses.json' with { type: 'json' }
const sample = name => structuredClone(source.cases.find(x => x.name === name).analysis)
const valid = source.cases.filter(x => x.analysis.result === 'ok')

for (const {name} of valid) test('official analysis 10.1.0 → device session: '+name,async()=>{
  const raw=sample(name)
  const flex=new Flex()
  const ready=await prepareAnalysis(flex,raw,'simulate')
  assert.ok(ready.ready)
  const {session, source:analysis}=ready
  let waits=0
  session.subscribe(()=>{
    if (session.status==='waiting') {
      ++waits
      queueMicrotask(()=>session.resume())
    }
  })
  const frozen=structuredClone(raw)
  raw.commands.length=0
  const ids=await ready.run()
  assert.equal(session.status,'completed')
  assert.equal(waits,name==='pause'?1:0)
  assert.equal(flex.engine.blocked,false)
  assert.equal(session.history.length,frozen.commands.length)
  assert.equal(session.bindings.length,frozen.modules.length+frozen.labware.length+frozen.pipettes.length)
  for (const [index,c] of frozen.commands.entries()) {
    const entry=session.history[index]
    assert.equal(entry.status,c.status)
    assert.equal(entry.command.commandType,c.commandType)
    assert.equal(entry.request.key,c.key)
    assert.equal(entry.source,'analysis')
    assert.equal(entry.sourceId,c.id)
    assert.ok(Object.isFrozen(entry.request.params))
    assert.deepEqual(analysis.steps[index].request.params,c.params)
    if (c.commandType==='loadLabware' || c.commandType==='loadLid') {
      const params=structuredClone(c.params)
      const path=structuredClone(c.result.locationSequence)
      for (const node of [params.location,...path]) for(const field of ['moduleId','labwareId','lidId']) {
        if (field in node) node[field]=ids[node[field]]
      }
      const {labwareId}=c.result
      assert.deepEqual(entry.request.params,params)
      assert.equal(entry.result,ids[labwareId])
      assert.notEqual(entry.result,labwareId)
      assert.deepEqual(entry.receipt,{
        labwareId:ids[labwareId],
        definitionUri:frozen.labware.find(item=>item.id===labwareId).definitionUri,
        locationSequence:path,
      })
      continue
    }
    if (c.commandType==='loadModule') {
      const device=flex.engine.devices.at(c.params.location.slotName)
      assert.equal(device.model,c.result.model)
      assert.equal(entry.result,ids[c.result.moduleId])
      assert.equal(device.id,entry.result)
      assert.notEqual(entry.result,c.result.moduleId)
      continue
    }
    if (c.commandType==='waitForResume') {
      assert.deepEqual(entry.receipt,c.result)
      continue
    }
    if (c.commandType==='createCSV' || c.commandType==='csvWriteRow') {
      const request=structuredClone(c.params)
      const receipt=structuredClone(c.result)
      if ('fileId' in request) request.fileId=ids[request.fileId]
      if ('fileId' in receipt) receipt.fileId=ids[receipt.fileId]
      assert.deepEqual(entry.request.params,request)
      assert.deepEqual(entry.receipt,receipt)
      continue
    }
    const trace=flex.engine.history.find(t=>t.key===c.key)
    assert.equal(trace.status,'succeeded')
    assert.equal(trace.commandType,c.commandType)
    const params=structuredClone(c.params)
    const result=structuredClone(c.result)
    if (params.moduleId) params.moduleId=ids[params.moduleId]
    if (params.task_ids) params.task_ids=params.task_ids.map(k=>ids[k])
    if (result.task_id) result.task_id=ids[result.task_id]
    if (result.task_ids) result.task_ids=result.task_ids.map(k=>ids[k])
    assert.deepEqual(entry.request.params,params)
    assert.deepEqual(trace.params,params)
    assert.deepEqual(trace.result,result)
    assert.deepEqual(entry.receipt,result)
  }
  if(name==='display'){
    assert.equal(flex.engine.railLights,true)
    assert.equal(flex.engine.now,750)
  } else if(name==='timer') {
    assert.equal(flex.engine.now,500)
    assert.equal(new Set(Object.values(ids)).size,2)
  } else if(name==='lid') {
    assert.equal(flex.deck.B1.module.lid_position,'open')
    assert.equal(flex.engine.history.at(-1).motion.intent.reason,'cycler-lid')
  } else if(name==='pair') {
    assert.equal(flex.deck.B1.module.state.labware_latch_status,'open')
    assert.equal(flex.deck.D1.module.state.labware_latch_status,'closed')
    assert.equal(flex.engine.history.at(-1).motion.intent.kind,'retract')
  }
  await assert.rejects(ready.run(),{name:'RunAlreadyStarted'})
})

test('analysis failure or missing input rejects even if prefix commands succeeded',async()=>{
  for(const name of ['missing','rejected']){
    const raw=sample(name)
    assert.equal(raw.commands[0].status,'succeeded')
    const f=new Flex()
    await assert.rejects(prepareAnalysis(f,raw,'simulate'),{name:'AnalysisNotReady'})
    assert.equal(f.engine.history.length,0)
    assert.equal(f.runSession,undefined)
  }
})
test('late errors in analysis do not start earlier commands or change the layout',async()=>{
  for(const edit of [
    a=>a.robotType='OT-2 Standard',
    a=>a.config.apiVersion=[2,32],
    a=>a.errors.push({}),
    a=>a.labware.push({id:'unresolved'}),
    a=>a.commands.at(-1).status='failed',
    a=>a.commands.at(-1).id=a.commands[0].id,
    a=>a.commands.at(-1).key=a.commands[0].key,
    a=>a.commands.at(-1).params.moduleId='foreign',
    a=>a.modules[0].location.slotName='A1',
    a=>a.commands.at(-1).commandType='absorbanceReader/openLid',
    a=>a.commands.at(-1).intent='fixit',
    a=>a.commands.at(-1).commandType='unknown',
    a=>Object.assign(a.commands.at(-1),{commandType:'home',params:{axes:['leftPlunger']}}),
    a=>Object.assign(a.commands.at(-1),{commandType:'custom',params:{}}),
    a=>a.commandPreconditions.isCameraUsed=true,
  ]){
    const raw=sample('lid')
    edit(raw)
    const f=new Flex()
    const before=f.snapshot()
    await assert.rejects(prepareAnalysis(f,raw,'simulate'),Error,edit.toString())
    assert.deepEqual(f.snapshot(),before)
    assert.equal(f.engine.history.length,0)
  }
  const timers=sample('timer')
  timers.commands.at(-1).params.task_ids[0]='missing'
  assert.throws(()=>readAnalysis(timers),{name:'InvalidAnalysis'})
})
test('verify leaves layout intact, simulate binds once and rejects stale preparation',async()=>{
  const f=new Flex()
  const a=sample('lid')
  const old=f.assembly
  const missing=await prepareAnalysis(f,a)
  assert.equal(missing.ready,false)
  assert.equal(f.assembly,old)
  const first=await prepareAnalysis(f,a,'simulate')
  const installed=f.assembly
  const next=await prepareAnalysis(f,a)
  assert.equal(next.ready,true)
  assert.equal(f.assembly,installed)
  await assert.rejects(first.run(),{name:'StaleLayout'})
  await next.run()
  assert.equal(f.assembly,installed)
})
test('stopping at a user wait never executes the tail of the analysis',async()=>{
  const f=new Flex()
  const ready=await prepareAnalysis(f,sample('pause'))
  const {session}=ready
  session.subscribe(()=>{if(session.status==='waiting')queueMicrotask(()=>session.stop())})
  await assert.rejects(ready.run(),{name:'RunStopped'})
  assert.equal(session.status,'stopped')
  assert.deepEqual(session.history.map(c=>c.status),['succeeded','cancelled'])
  assert.equal(f.engine.blocked,false)
})
test('imported and nested request formats cannot silently use flat defaults',async()=>{
  const f=new Flex()
  for(const command of [
    {commandType:'home',params:{axes:['unknown']}},
    {commandType:'home',params:{},homeAxes:['x']},
    {commandType:'setRailLights',params:{on:'false'}},
  ]) await assert.rejects(f.engine.execute(command),{name:'InvalidCommand'})
  await assert.rejects(f.engine.submit({commandType:'waitForResume',params:{}}),{name:'RunNotStarted'})
  assert.equal(f.engine.history.length,0)
  await f.engine.submit({commandType:'setStatusBar',params:{animation:'off'}})
  assert.equal(f.snapshot().statusBar,'off')
})
