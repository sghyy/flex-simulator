import {RunSession} from '../src/flex/runner/runSession.ts'
import {Engine} from '../src/flex/engine/engine.ts'
import {Devices} from '../src/flex/runtime/devices.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Flex} from '../src/flex/api/flex.ts'
import {prepareAnalysis,readAnalysis,runSequence} from '../src/flex/commands/analysis.ts'
import {sourceFromAnalysis} from '../src/flex/runtime/protocolCatalog.ts'
import {createProtocolRun} from '../src/flex/runner/protocolRun.ts'
import {change} from '../src/flex/runtime/assembly.ts'
import source from './reference/analyses.json' with {type:'json'}

const sample=name=>structuredClone(source.cases.find(x=>x.name===name).analysis)
const flush=()=>new Promise(resolve=>setImmediate(resolve))
function sharedLayout() {
  return change({},{kind:'set',slot:'left',part:'single50'})
}
for (const name of ['lid','display','pair','csv','pause','timer','wares','covered','stacker']) {
  test('controller and headless consume the same analysis: '+name,async()=>{
    const raw=sample(name)
    const f=new Flex(sharedLayout())
    const catalog=sourceFromAnalysis(raw,{id:name,title:name})
    const ctl=createProtocolRun(f,catalog,{strategy:()=> 'simulate'})
    const send=type=>ctl.act({type})
    assert.equal(ctl.read().steps.length,0)
    await send('analyze')
    assert.equal(ctl.read().steps.length,raw.commands.length)
    const tool=f.assembly.left
    if(!ctl.read().ready) await send('apply')
    assert.ok(ctl.read().ready,ctl.read().message)
    assert.equal(f.assembly.left,tool)
    const independent=new Flex(f.assembly)
    const expected=await prepareAnalysis(independent,raw)
    expected.session.subscribe(()=>{
      if(expected.session.status==='waiting')queueMicrotask(()=>expected.session.resume())
    })
    await expected.run()
    await send('play')
    await flush()
    if(name==='pause'){
      assert.equal(ctl.read().phase,'waiting')
      await send('resume')
      await flush()
    }
    assert.equal(ctl.read().phase,'completed',ctl.read().message)
    assert.equal(ctl.read().history[0].completed,raw.commands.length)
    const digest=session=>session.history.map(r=>[r.sourceId,r.command.commandType,r.status,r.startedMs,r.endedMs])
    assert.deepEqual(digest(f.runSession),digest(expected.session))
    assert.deepEqual(f.engine.history,independent.engine.history)
    assert.deepEqual(f.engine.snapshot().hardware,independent.engine.snapshot().hardware)
    if (name==='csv') {
      assert.notEqual(f.runSession.outputFiles[0].fileId,expected.session.outputFiles[0].fileId)
      assert.equal(f.runSession.outputFiles[0].contents,expected.session.outputFiles[0].contents)
      assert.deepEqual(f.runSession.outputFiles[0].rows,[['Name','Note'],['Preview','Text, "quoted"'],['Short','']])
    }
  })
}

test('binding to a mounted device is distinct from creating or editing the installation',async()=>{
  const f=new Flex(sharedLayout())
  const before=f.assembly
  const {session}=await f.prepareRun({positions:{},scope:'dependencies'})
  await session.run(async()=>{
    const request={commandType:'loadPipette',params:{mount:'left',pipetteName:'p50_single_flex'}}
    await assert.rejects(session.submit({...request,params:{...request.params,mount:'right'}}),{name:'PipetteNotLoadedError'})
    const id=await session.submit(request)
    assert.equal(id,before.left.id)
    assert.equal(session.bindings.length,1)
    assert.equal(session.bindings[0].instanceId,id)
    assert.equal(session.history[0].receipt.pipetteId,id)
    assert.equal(f.assembly,before)
  })
})
test('a TS context and raw requests share one queue and one output identity',async()=>{
  const f=new Flex()
  const {session}=await f.prepareRun({positions:{}})
  let ref
  await session.run(async ctx=>{
    await ctx.set_rail_lights({on:false})
    const file=await ctx.create_csv({filename:'Review',title_row:['A','B']})
    ref=file
    await file.write_row({row:['Hi','Hello']})
    assert.equal(session.outputFiles[0].contents,file.contents)
    assert.equal(session.history.at(-1).request.params.fileId,session.outputFiles[0].fileId)
    await session.submit({commandType:'setRailLights',params:{on:true}})
  })
  assert.deepEqual(session.history.map(r=>r.request.commandType),['setRailLights','createCSV','csvWriteRow','csvWriteRow','setRailLights'])
  await assert.rejects(ref.write_row({row:['1','2']}),{name:'RunClosed'})
  const next=await f.prepareRun({positions:{}})
  await next.session.replay(session.history)
  assert.deepEqual(next.session.outputFiles[0].rows,session.outputFiles[0].rows)
  assert.notEqual(next.session.outputFiles[0].fileId,session.outputFiles[0].fileId)
})
test('duplicate empty file IDs, bad widths and wrong row inputs fail before home',async()=>{
  for (const edit of [
    a=>a.commands[2].params.rowData.pop(),
    a=>a.commands[2].params.fileId='unknown',
    a=>a.commands.push({...a.commands[1],key:'dup',id:'dup'}),
  ]){
    const a=sample('csv'), f=new Flex()
    edit(a)
    await assert.rejects(prepareAnalysis(f,a))
    assert.equal(f.runSession,undefined)
    assert.equal(f.engine.history.length,0)
  }
})

test('canvas access is checked before earlier steps and cannot outlive the session',async()=>{
  const f=new Flex()
  const raw=sample('display')
  const last=raw.commands.at(-1)
  Object.assign(last,{commandType:'captureImage',params:{fileName:'scene'}})
  raw.commandPreconditions.isCameraUsed=true
  await assert.rejects(prepareAnalysis(f,raw),{name:'CameraUnavailable'})
  assert.equal(f.engine.history.length,0)
  let resolveFrame
  const frame=new Promise(r=>{resolveFrame=r})
  f.bindFrameCapture(()=>frame)
  const pending=await prepareAnalysis(f,raw)
  const work=pending.run()
  await flush()
  assert.equal(pending.session.history.at(-1).status,'running')
  pending.session.stop()
  resolveFrame(new Uint8Array([1,2,3]))
  await assert.rejects(work,{name:'RunStopped'})
  await flush()
  assert.deepEqual(pending.session.capturedImages,{})
  const next=await prepareAnalysis(f,raw)
  await next.run()
  const receipt=next.session.history.at(-1).receipt
  assert.deepEqual(receipt.resolution,[1920,1080])
  const view=next.session.context.captured_images.scene
  view[0]=99
  assert.equal(next.session.capturedImages.scene[0],1)
})

test('device commands need no TypeScript protocol instance, including analysis and replay',async()=>{
  const analysis=readAnalysis(sample('display'))
  const engine=new Engine(new Devices())
  const first=new RunSession(engine)
  assert.throws(()=>first.context,{name:'ProtocolContextUnavailable'})
  await runSequence(first,analysis.steps)
  assert.equal(first.status,'completed')
  const second=new RunSession(engine,()=>assert.fail('unexpected protocol context'))
  await second.replay(first.history)
  assert.equal(second.status,'completed')
  assert.equal(engine.now,1500)
  const f=new Flex()
  f.createProtocolContext=()=>assert.fail('unexpected interactive API')
  const prepared=await prepareAnalysis(f,sample('display'))
  await prepared.run()
  const controller=createProtocolRun(f,sourceFromAnalysis(sample('display'),{id:'check',title:'check'}))
  await controller.act({type:'analyze'})
  await controller.act({type:'play'})
  await flush()
  assert.equal(controller.read().phase,'completed')
})
