import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { prepareAnalysis } from '../src/flex/commands/analysis.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import source from './reference/analyses.json' with { type: 'json' }

const sample = name => structuredClone(source.cases.find(c => c.name === name).analysis)
const fresh = async f => (await f.prepareRun({scope:'dependencies',positions:{}})).session
const combine = () => {
  // Deliberately combine two independent traces to stress the shared carrier.
  // This is a simulator regression, not an extra upstream fixture.
  const a=sample('wares'), b=sample('stacker')
  a.commands.splice(1,0,b.commands[1])
  a.modules=b.modules
  return a
}

test('a dependency preview has no side effects and repeated object bindings reuse live instances', async () => {
  const a=sample('wares'), f=new Flex(change({}, {kind:'set', slot:'B3', part:'staging'}))
  const empty=f.assembly
  const preview=await prepareAnalysis(f,a)
  assert.equal(preview.ready,false)
  assert.deepEqual(preview.changes.map(c=>c.slot),['A1','A2','A3','A3+'])
  assert.equal(f.assembly,empty)
  assert.equal(f.runSession,undefined)
  const first=await prepareAnalysis(f,a,'simulate')
  const layout=f.assembly, ids=await first.run()
  assert.equal(layout.B3,empty.B3)
  assert.equal(layout.A1.part,layout.A2.part)
  assert.notEqual(layout.A1.id,layout.A2.id)
  const tree=f.engine.devices, parent=tree.at('A3'), child=tree.at('A3+')
  assert.equal(child.assemblyParent,parent)
  assert.equal(child.labware.parent,parent.labware)
  assert.equal(parent.labware.children[0],child.labware)
  const again=await prepareAnalysis(f,a)
  assert.ok(again.ready && !again.changed)
  assert.deepEqual(await again.run(),ids)
  assert.equal(f.assembly,layout)
  assert.equal(tree.at('A3+'),child)
  assert.ok(first.session.bindings.every(b=>!again.session.bindings.some(n=>n.bindingId===b.bindingId)))
})

test('single third-column surface, shared fixture and external stacker retain distinct identities', async () => {
  const f=new Flex(), a=combine()
  const prepared=await prepareAnalysis(f,a,'simulate')
  const ids=await prepared.run()
  const {devices:tree}=f.engine
  const carrier=tree.at('A3'), surface=tree.at('A3+'), child=tree.at('A3++')
  assert.equal(carrier.id,ids[a.modules[0].id])
  assert.equal(surface.assemblyParent,carrier)
  assert.equal(surface.labware.parent,'A3')
  assert.equal(child.labware.parent,surface.labware)
  assert.deepEqual(prepared.session.bindings.map(b=>b.position),['A4','A1','A2','A3+','A3++'])
  const replay=await fresh(f)
  await replay.replay(prepared.session.history)
  assert.deepEqual(replay.history.map(h=>h.receipt),prepared.session.history.map(h=>h.receipt))
  const old=f.assembly
  const another=await prepareAnalysis(f,sample('wares'))
  assert.equal(another.ready,true)
  await another.run()
  assert.equal(f.assembly,old)
  assert.equal(tree.at('A3'),carrier)
})

test('only the declared lid changes when a model is uncovered and covered again',async()=>{
  const f=new Flex(), a=sample('covered')
  const p=await prepareAnalysis(f,a,'simulate')
  await p.run()
  const tree=f.engine.devices, body=tree.at('B1'), lid=tree.at('B1+')
  assert.equal(lid.labware.parent,body.labware)
  const open=sample('covered')
  delete open.labware[0].lid_id
  open.labware.pop()
  open.commands.pop()
  const preview=await prepareAnalysis(f,open)
  assert.deepEqual(preview.changes.map(c=>c.slot),['B1+'])
  assert.equal(tree.at('B1+'),lid)
  await (await prepareAnalysis(f,open,'simulate')).run()
  assert.equal(tree.at('B1'),body)
  assert.equal(lid.valid,false)
  await (await prepareAnalysis(f,a,'simulate')).run()
  assert.equal(tree.at('B1'),body)
  assert.notEqual(tree.at('B1+').id,lid.id)
  const session=await fresh(f)
  const before=f.engine.history.length
  await assert.rejects(session.replay(p.session.history))
  assert.equal(f.engine.history.length,before)
  assert.equal(session.history.length,0)
})

test('object references need a live binding in the same session, including reload',async()=>{
  const f=new Flex(), a=sample('covered')
  const p=await prepareAnalysis(f,a,'simulate')
  await p.run()
  const [,body,lid]=p.session.history
  const reload={commandType:'reloadLabware',params:{labwareId:body.result}}
  for(const r of [reload,lid.request,{...reload,params:{labwareId:a.labware[0].id}}]) {
    const s=await fresh(f)
    await assert.rejects(s.runDevice(()=>s.submit(r)))
    assert.deepEqual(s.bindings,[])
  }
  const s=await fresh(f)
  await s.runDevice(async()=>{
    await s.submit(body.request)
    assert.equal(await s.submit(reload),body.result)
    assert.equal(await s.submit(lid.request),lid.result)
  })
  assert.equal(s.bindings.length,2)
  assert.deepEqual(s.history[1].receipt,body.receipt)
})

test('bad analysis graphs reject atomically before a valid prefix reaches the engine',async()=>{
  const cases={
    covered:[
      a=>delete a.labware[0].lid_id,
      a=>a.labware[1].lid_id=a.labware[0].id,
      a=>a.commands[2].result.locationSequence[0].lidId=a.labware[0].id,
      a=>a.commands[2].params.location.labwareId='foreign',
      a=>a.commands[2].result.locationSequence[0].labwareId='foreign',
      a=>a.commands[1].result.definition.dimensions.zDimension++,
      a=>a.commands[1].result.definition.wells.A1.x++,
      a=>a.commands[1].result.offsetId='unknown',
      a=>a.commands[1].result.definition=null,
      a=>a.commands[1].params.version++,
      a=>a.commands[1].params.namespace='unknown',
      a=>a.labware[0].definitionUri='different',
      a=>a.labware[1].loadName='different',
      a=>a.labware[1].location={slotName:'B1'},
      a=>a.labware.push({...a.labware[0],id:'extra'}),
      a=>a.commands.splice(1,2,a.commands[2],a.commands[1]),
      a=>a.labwareOffsets=[{}],
      a=>a.liquids=[{}],
    ],
    wares:[
      a=>a.commands.at(-1).result.locationSequence.pop(),
      a=>a.commands[1].result.locationSequence[0].addressableAreaName='D4',
      a=>a.commands[2].result.locationSequence[1].cutoutId='cutoutD1',
      a=>a.commands[3].result.locationSequence[1].possibleCutoutFixtureIds.pop(),
      a=>a.commands[3].result.locationSequence[1].possibleCutoutFixtureIds[1]='unknown',
      a=>{a.commands[2].params.location.slotName='A1';a.labware[1].location.slotName='A1'},
      a=>a.commands[2].result.labwareId=a.labware[0].id,
    ],
    stacker:[a=>{a.commands[1].params.location.slotName='A4';a.modules[0].location.slotName='A4'}],
    display:[a=>a.labware=null],
  }
  const f=new Flex(), initial=f.assembly
  for (const [name,edits] of Object.entries(cases)) for (const edit of edits) {
    const a=sample(name)
    edit(a)
    await assert.rejects(prepareAnalysis(f,a,'simulate'),Error,edit.toString())
    assert.equal(f.assembly,initial)
    assert.equal(f.engine.history.length,0)
    assert.equal(f.runSession,undefined)
  }
})

test('a synthetic reload receipt is resolved against the same local object or the entire batch is refused',async()=>{
  const a=sample('wares')
  const last=a.commands.at(-1)
  const {labwareId,locationSequence}=last.result
  a.commands.push({
    ...structuredClone(last),commandType:'reloadLabware',id:'reload',key:'reload-key',
    params:{labwareId},result:{labwareId,locationSequence:structuredClone(locationSequence)},
  })
  const f=new Flex()
  const p=await prepareAnalysis(f,a,'simulate')
  const ids=await p.run()
  const record=p.session.history.at(-1)
  assert.equal(record.result,ids[labwareId])
  assert.equal(record.request.params.labwareId,ids[labwareId])
  assert.equal(p.session.bindings.length,a.labware.length)
  assert.deepEqual(record.receipt,p.session.history.at(-2).receipt)
  for (const alter of [
    c=>c.params.labwareId='missing',
    c=>c.result.labwareId='other',
    c=>c.result.offsetId='offset',
    c=>c.result.locationSequence[0].labwareId=a.labware[0].id,
  ]) {
    const bad=structuredClone(a)
    alter(bad.commands.at(-1))
    const fresh=new Flex()
    await assert.rejects(prepareAnalysis(fresh,bad,'simulate'))
    assert.deepEqual(fresh.assembly,{})
    assert.equal(fresh.engine.history.length,0)
  }
})
