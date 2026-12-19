import test from 'node:test'
import assert from 'node:assert/strict'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {catalogue} from '../src/flex/playback/catalogue.ts'
import {navigationIndex} from '../src/flex/timeline/navigation.ts'

const entry=(commandType,params={},result={})=>({commandType,params,result,status:'succeeded'})
const note=entry('comment',{message:'Anchor'})
const light=entry('setRailLights',{on:false})

test('each service marker is visible without inventing a mesh path or changing the scene',()=>{
  const labels=[...catalogue.keys()].filter(k=>catalogue.get(k)==='marker')
  assert.equal(labels.length,7)
  const movie=makeRecording({commands:[note,...labels.map(k=>entry(k)),light]})
  const index=navigationIndex(movie)
  const events=index.events.filter(row=>row.kind==='record')
  assert.equal(events.length,labels.length)
  const baseline=movie.motion.sample(0)
  for(const row of events) {
    const cue=movie.cues[row.source]
    assert.equal(cue.timing,'state')
    assert.equal(row.at,cue.start)
    assert.ok(row.label.includes('仅事件'))
    assert.ok(row.en.includes('Event only'))
    assert.deepEqual(movie.motion.sample(row.at),baseline)
    assert.deepEqual(movie.modules.sample(row.at),movie.modules.sample(0))
  }
  assert.equal(movie.modules.sample(movie.duration).railLights,false)
  assert.deepEqual(movie.motion.sample(movie.duration),baseline)
})

test('an unsupported record stops before a later declaration and retains file-level hardware',()=>{
  for(const [type,mode] of [...catalogue,['constructor',undefined],['unknown',undefined]]){
    if(mode && !['otherRobot','unsupported'].includes(mode))continue
    const movie=makeRecording({
      modules:[{id:'global',model:'temperatureModuleV2',location:{slotName:'B1'}}],
      commands:[note,entry(type),entry('loadModule',{model:'unrecognized',location:{slotName:'B1'}},{moduleId:'after'}),light],
    })
    assert.equal(movie.count,4)
    assert.equal(movie.cues.length,2)
    assert.ok(movie.cues[1].issue.includes('#2 · '+type))
    assert.equal(movie.duration,movie.cues[0].end)
    assert.deepEqual([...movie.layout.modules.keys()],['global'])
    assert.equal(movie.modules.sample(movie.duration).railLights,true)
    assert.throws(()=>makeRecording({commands:[entry(type)]}),/#1/)
  }
})

test('an invalid wait is not shortened to a minimum interval',()=>{
  for(const seconds of [-1,NaN,Number.MAX_VALUE,undefined]){
    const movie=makeRecording({commands:[note,entry('waitForDuration',{seconds}),light]})
    assert.match(movie.cues.at(-1).issue,/#2/)
    assert.equal(movie.duration,movie.cues[0].end)
  }
  assert.equal(makeRecording({commands:[entry('waitForDuration',{seconds:0})]}).cues[0].issue,undefined)
})

test('recorded manual handoff reveals a nested display group once, with no shuttle motion',()=>{
  const empty={dimensions:{xDimension:120,yDimension:79,zDimension:6}}
  const commands=[
    entry('loadModule',{location:{slotName:'C3'},model:'flexStackerModuleV1'},{moduleId:'tower'}),
    entry('flexStacker/setStoredLabware',{moduleId:'tower'},{
      primaryLabwareDefinition:empty,adapterLabwareDefinition:empty,lidLabwareDefinition:empty,count:2}),
    entry('unsafe/flexStacker/manualRetrieve',{moduleId:'tower'},{labwareId:'object',adapterId:'base',lidId:'lid'}),
    note,
  ]
  const movie=makeRecording({commands})
  const edge=movie.cues[2]
  assert.equal(edge.issue,undefined)
  assert.equal(edge.events.filter(e=>e.kind==='release').length,1)
  for(const ms of [edge.end,edge.end-0.001,edge.end+0.001,edge.start]) {
    const before=ms<edge.end
    const module=movie.modules.sample(ms).modules.get('tower')
    assert.equal(module.count,before?2:1)
    assert.equal(module.shuttle,0)
    const tree=movie.instances(ms)
    assert.equal(tree.getParent('object'),'base')
    assert.equal(tree.getParent('lid'),'object')
    for(const id of ['base','object','lid'])
      assert.equal(movie.motion.sample(ms).objects.get(id).offDeck,before)
  }
  const failed=makeRecording({commands:[commands[0],commands[2]]})
  assert.match(failed.cues.at(-1).issue,/#2/)
  assert.equal(failed.motion.sample(failed.duration).objects.size,0)
})
