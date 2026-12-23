import { showcase } from './fixtures/showcase.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createLibrary } from '../src/flex/playback/library.ts'
import { checkPreparation, hardwareRows, requirements } from '../src/flex/playback/requirements.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { planHardware } from '../src/flex/runtime/runSetup.ts'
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
const needs = (positions, deckSlots=[]) => ({
  hardware: Object.entries(positions).map(([slot,part])=>({slot,part})),
  deckSlots, labware: [],
})
const mounted = positions => planHardware({},{positions}).next

test('preparation compares required positions only, even when exact setup comparison would remove extras',()=>{
  const state=mounted({left:'single50',right:'eight50',extension:'grip',roof:'hepa',C1:'shaker',B2:'magnetic'})
  const before=JSON.stringify(state)
  for (const positions of [{},{left:'single50'},{right:'eight50'},{C1:'shaker'}]) {
    const request=needs(positions,['D1'])
    const checked=checkPreparation(request,state)
    assert.equal(checked.ready,true)
    assert.deepEqual(checked.problems,[])
    assert.deepEqual(hardwareRows(request,checked),request.hardware)
    assert.equal(planHardware(state,{positions,scope:'exact'}).ready,false)
  }
  const missing=checkPreparation(needs({left:'single50'}),mounted({right:'single50'}))
  assert.deepEqual(missing.problems,[{slot:'left',expected:'single50',actual:undefined,kind:'missing'}])
  assert.equal(JSON.stringify(state),before)
})

test('each spanning conflict is reported at the required position in either direction',()=>{
  for (const [large,small] of [
    [{left:'head200'},{right:'eight50'}],
    [{B1:'cycler'},{A1:'temperature'}],
    [{A3:'vacuumShort'},{B3:'reader'}],
  ]) {
    for (const [target,original] of [[large,small],[small,large]]) {
      const request=needs(target)
      const [[slot,expected]]=Object.entries(target)
      const [[actualSlot,actual]]=Object.entries(original)
      const check=checkPreparation(request,mounted({...original,extension:'grip'}))
      assert.equal(check.ready,false)
      assert.deepEqual(check.problems,[{slot,expected,actual,actualSlot,kind:'conflict'}])
      assert.deepEqual(hardwareRows(request,check),[{slot,part:expected,problem:check.problems[0]}])
    }
  }
  const state=mounted({A3:'vacuumTall'})
  assert.equal(checkPreparation(needs({A3:'vacuum'}),state).ready,true)
  assert.equal(checkPreparation(needs({A3:'vacuumShort'}),state).ready,false)
  assert.deepEqual(checkPreparation(needs({B3:'staging'}),state).problems,[{
    slot:'B4',expected:'staging',actualSlot:'A3',actual:'vacuumTall',kind:'conflict',
  }])
})

test('shared fixtures expose logical components and flag only the mismatched ones',()=>{
  for (const [inner,stacker,staging] of [
    ['magnetic','stackerMagnetic','stagingMagnetic'],
    ['chute','stackerChute','chuteStaging'],
    ['chuteCovered','stackerChuteCovered','chuteStagingCovered'],
  ]) {
    const state=mounted({D3:stacker})
    for (const requested of [inner,'stacker',stacker]) {
      assert.equal(checkPreparation(needs({D3:requested}),state).ready,true)
    }
    const request=needs({D3:staging})
    const check=checkPreparation(request,state)
    assert.deepEqual(check.problems,[{slot:'D4',expected:'staging',actual:'stacker',kind:'conflict'}])
    assert.deepEqual(hardwareRows(request,check),[
      {slot:'D3',part:inner},
      {slot:'D4',part:'staging',problem:check.problems[0]},
    ])
    const incomplete=checkPreparation(request,mounted({D3:'staging'}))
    assert.deepEqual(incomplete.problems,[{slot:'D3',expected:inner,actual:undefined,kind:'missing'}])
    assert.equal(hardwareRows(request,incomplete)[1].problem,undefined)
  }
  const request=needs({D3:'stackerChute'})
  const check=checkPreparation(request,mounted({D3:'stackerChuteCovered'}))
  assert.deepEqual(check.problems,[{slot:'D3',expected:'chute',actual:'chuteCovered',kind:'conflict'}])
  assert.equal(checkPreparation(needs({D3:'chuteCovered'}),mounted({D3:'stackerChute'})).ready,true)
  assert.deepEqual(checkPreparation(needs({D3:'staging'}),mounted({D3:'reader'})).problems,[{
    slot:'D4',expected:'staging',actual:'reader',actualSlot:'D3',kind:'conflict',
  }])
})

test('usable deck surfaces include later transfer destinations, independent of initial staging',async()=>{
  const library=createLibrary()
  const e=(await library.importFile(new File([JSON.stringify(showcase.source)],showcase.filename))).entry
  assert.deepEqual(e.deckSlots,['D2','B2'])
  assert.equal(e.labware.some(w=>w.slot==='B2'),false)
  const state=mounted({extension:'grip',B2:'magnetic',B3:'staging',C2:'magnetic'})
  const check=library.check(e.id,state)
  assert.deepEqual(check.problems,[{slot:'B2',expected:undefined,actual:'magnetic',kind:'conflict'}])
  assert.deepEqual(hardwareRows(e,check).map(row=>row.slot),['extension','B2'])
  await assert.rejects(library.recording(e.id,state),/B2/)
  const preview=await library.recording(e.id)
  assert.equal(preview.layout.assembly.B2,undefined)
  assert.equal(state.B2.part,'magnetic')
})

test('a later recorded visit also reserves its surface without a displayed object',()=>{
  const visit=(addressableAreaName,issue)=>({
    command:{commandType:'moveToAddressableArea',params:{addressableAreaName}},issue,
  })
  const request=requirements({
    layout:{assembly:{},wares:new Map()},
    cues:[visit('B2'),visit('B2'),visit('C2','unavailable'),visit('not-a-slot')],
  })
  assert.deepEqual(request.deckSlots,['B2'])
  const checked=checkPreparation(request,mounted({B2:'magnetic',C2:'magnetic'}))
  assert.deepEqual(checked.problems.map(p=>p.slot),['B2'])
})

test('the exhibition is separate from an empty import list and uses the default display setup', async()=>{
  const library = createLibrary()
  await library.ready
  assert.deepEqual(library.entries.filter(e=>!e.builtin),[])
  const demo = (await library.importFile(new File([JSON.stringify(showcase.source)],showcase.filename))).entry
  assert.ok(!demo.builtin)
  assert.equal(demo.lastUsed,undefined)
  assert.equal(demo.hasParameters,false)
  for(const e of library.entries.filter(e=>e.builtin)) assert.equal(await library.remove(e.id),false)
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
  assert.equal(library.entries.filter(row=>!row.builtin).length,2)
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

test('a fourth-column-only display preserves the unused third-column surface and its contents',async()=>{
  const library=createLibrary()
  const {entry}=await library.importFile(file({commands:[display('outside',{slotName:'A4'})]}))
  const state=set(set(mounted({A3:'staging'}),'A3+','rack'),'A4','covered')
  const before=JSON.stringify(state)
  assert.deepEqual(hardwareRows(entry,library.check(entry.id,state)),[{slot:'A4',part:'staging'}])
  const movie=await library.recording(entry.id,state)
  assert.equal(movie.layout.assembly['A3+'],state['A3+'])
  assert.equal(movie.layout.assembly.A4,undefined)
  assert.equal(movie.instances(0).getInstance('outside').slot,'A4')
  assert.equal(JSON.stringify(state),before)
  const combined=mounted({A3:'stagingMagnetic'})
  assert.equal(library.check(entry.id,combined).ready,true)
  assert.equal((await library.recording(entry.id,combined)).layout.assembly.A3.part,'stagingMagnetic')
  const {entry:both}=await library.importFile(file({commands:[
    display('outside',{slotName:'A4'}),display('inside',{slotName:'A3'}),
  ]}))
  assert.deepEqual(library.check(both.id,combined).problems,[{
    slot:'A3',expected:undefined,actual:'magnetic',kind:'conflict',
  }])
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
