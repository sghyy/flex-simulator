import assert from 'node:assert/strict'
import test from 'node:test'
import { createLibrary } from '../src/flex/playback/library.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { readJSON } from '../src/flex/playback/fileControls.ts'

const file = (data, filename='display.json') => new File(['\ufeff' + JSON.stringify(data)], filename)
const light = { commandType:'setRailLights', params:{on:true}, result:{} }
const display = (id, location) => ({
  commandType:'loadLabware', params:{ loadName:'display', location },
  result: { labwareId:id, definition:{
    metadata:{displayName:'Panel ' + id}, dimensions:{ xDimension:123, yDimension:81, zDimension:10 },
  } },
})
const set = (state,slot,part) => change(state,{kind:'set',slot,part})

test('the exhibition is separate from an empty import list and uses the default display setup', async()=>{
  const library = createLibrary()
  await library.ready
  assert.deepEqual(library.entries.filter(e=>!e.builtin),[])
  const demo = library.get('showcase')
  assert.ok(demo.builtin)
  assert.equal(demo.lastUsed,undefined)
  assert.equal(demo.hasParameters,false)
  assert.equal(await library.remove(demo.id),false)
  assert.deepEqual(library.check(demo.id,{}).problems,[{
    slot:'extension', expected:'grip', actual:undefined, kind:'missing',
  }])
  await assert.rejects(library.recording(demo.id,{}),/extension/)
  const manual = change({},{kind:'preset',name:'showcase'})
  const before = JSON.stringify(manual)
  assert.equal(library.check(demo.id,manual).ready,true)
  const checked = await library.recording(demo.id,manual)
  const quick = await library.recording(demo.id)
  assert.equal(checked.cues.at(-1).issue,undefined)
  assert.equal(checked.cues.filter(c=>c.pause).length,1)
  assert.equal(quick.layout.assembly.left,undefined)
  assert.equal(checked.layout.assembly.left,manual.left)
  assert.equal(checked.layout.assembly.B1,manual.B1)
  assert.notEqual(checked.layout.assembly.extension.id,manual.extension.id)
  assert.equal(checked.instances(0).getParent('panel'),'D2')
  assert.equal(checked.instances(checked.duration).getParent('panel'),'B2')
  assert.equal(checked.duration,quick.duration)
  assert.equal(JSON.stringify(manual),before)
  assert.equal(library.check(demo.id,change({},{kind:'preset',name:'full'})).problems
    .some(p=>p.kind==='conflict'&&p.slot==='B2'&&p.actual==='magnetic'),true)
})

test('imported file metadata stays local, parameters reduce to presence only and partial results remain labelled',async()=>{
  const library = createLibrary()
  await library.ready
  assert.equal(library.persistent,false)
  const data={
    metadata:{protocolName:'Light study',author:'Local',description:'LED'},
    createdAt:'2026-12-02T23:30:00Z',runTimeParameters:[{displayName:'private',value:'hidden'}],
    liquids:[{displayName:'Indigo',displayColor:'#441177'},{displayName:'Gray',displayColor:'invalid'},{}],
    commands:[light,{commandType:'unknown',result:{}},display('future',{slotName:'A2'})],
  }
  assert.deepEqual(await readJSON(file({data})),{data})
  const { entry } = await library.importFile(file({data}))
  assert.equal(entry.title,'Light study')
  assert.equal(entry.author,'Local')
  assert.equal(entry.description,'LED')
  assert.equal(entry.createdAt,data.createdAt)
  assert.equal(entry.hasParameters,true)
  assert.doesNotMatch(JSON.stringify(entry),/private|hidden/)
  assert.deepEqual(entry.liquids,[{name:'Indigo',color:'#441177'},{name:'Gray'}])
  assert.equal(entry.stop.step,2)
  assert.equal((await library.recording(entry.id)).cues.at(-1).issue,entry.stop.issue)
  assert.equal(entry.steps,3)
  assert.deepEqual(entry.labware,[])
  assert.equal(entry.lastUsed,undefined)
  assert.equal((await library.importFile(file({data}))).entry.id,entry.id)
  const other=(await library.importFile(file({analysis:{commands:[light],runTimeParameters:[]}}))).entry
  assert.notEqual(entry.id,other.id)
  assert.equal(other.title,'display.json')
  assert.equal(other.hasParameters,false)
  assert.equal(other.createdAt,undefined)
  assert.equal(other.liquids,undefined)
  await library.markUsed(entry.id)
  assert.equal(library.entries[0].id,entry.id)
  assert.ok(library.entries[0].lastUsed>0)
  await assert.rejects(library.importFile(file({commands:[]})))
  await assert.rejects(library.importFile(new File(['{'],'bad.json')))
  assert.equal(library.entries.length,3)
  assert.equal(await library.remove(entry.id),true)
  assert.equal(library.get(entry.id),undefined)
  assert.equal(await library.remove(entry.id),false)
  await assert.rejects(library.recording(entry.id))
})

test('the first attachment is independent of the final summary and later arrivals',async()=>{
  const library = createLibrary()
  const data={
    files:[{name:'exhibition.json'}],
    labware:[{id:'initial',location:{slotName:'C2'}}],
    commands:[
      display('initial',{slotName:'C3'}),
      display('stacked',{labwareId:'initial'}),
      display('away','offDeck'),
      light,
      display('late',{slotName:'C2'}),
    ],
  }
  const {entry} = await library.importFile(file(data))
  assert.equal(entry.title,'exhibition.json')
  assert.deepEqual(entry.labware.map(w=>[w.name,w.initial,w.offDeck,w.slot]),[
    ['Panel initial',true,false,'C3'],
    ['Panel stacked',true,false,'C3'],
    ['Panel away',true,true,undefined],
    ['Panel late',false,false,'C2'],
  ])
  assert.equal(library.check(entry.id,set({},'C2','magnetic')).ready,false)
  const shared = set({},'C3','staging')
  const strict = await library.recording(entry.id,shared)
  const opening = strict.instances(0)
  assert.equal(opening.getParent('initial'),shared.C3.id)
  assert.equal(opening.getParent('stacked'),'initial')
  assert.equal(opening.getInstance('stacked').slot,'C3++')
  assert.equal(opening.getInstance('late'),undefined)
  assert.equal(strict.instances(strict.duration).getParent('late'),'C2')
  assert.deepEqual(opening.getWorldPose('initial'),(await library.recording(entry.id)).instances(0).getWorldPose('initial'))
})

test('the recorded shared carrier adds no duplicate depth, and multi-slot conflicts are surfaced',async()=>{
  const library=createLibrary()
  const {entry:e}=await library.importFile(file({commands:[
    display('panel',{slotName:'A3'}),display('outside',{slotName:'A4'}),
  ]}))
  assert.equal(library.check(e.id,{}).ready,false)
  const state=set({},'A3','staging')
  const movie=await library.recording(e.id,state)
  assert.equal(movie.instances(0).getInstance('panel').slot,'A3+')
  assert.equal(movie.instances(0).getInstance('outside').slot,'A4')
  const {entry:blocked}=await library.importFile(file({commands:[display('panel',{slotName:'A1'})]}))
  const conflict=library.check(blocked.id,set({},'B1','cycler'))
  assert.deepEqual(conflict.problems.map(p=>[p.kind,p.slot,p.actual]),[['conflict','A1','cycler']])
})

test('verified display uses the configured port and a temporary identity; unrelated devices are preserved',async()=>{
  const library=createLibrary()
  const {entry}=await library.importFile(file({commands:[
    {commandType:'loadModule',params:{location:{slotName:'C1'},model:'temperatureModuleV2'},result:{moduleId:'display-unit'}},
    light,
  ]}))
  const installed=set(set({},'C1','temperature'),'A3','staging')
  const state=change(installed,{kind:'usb',slot:'C1',port:8})
  assert.equal(library.check(entry.id,state).ready,true)
  const movie=await library.recording(entry.id,state)
  assert.equal(movie.layout.assembly.C1.usbPort,8)
  assert.notEqual(movie.layout.assembly.C1.id,state.C1.id)
  assert.equal(movie.hardwareId('C1'),'display-unit')
  assert.equal(movie.layout.assembly.A3,state.A3)
  assert.equal(library.check(entry.id,set({},'C1','shaker')).ready,false)
})
