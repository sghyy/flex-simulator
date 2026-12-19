import assert from 'node:assert/strict'
import test from 'node:test'
import { createLibrary } from '../src/flex/playback/library.ts'
import { deckSnapshot, protocolDetails } from '../src/flex/playback/protocolDetails.ts'

const light = {commandType:'setRailLights', params:{on:true}, result:{}}
const panel = (id,location) => ({
  commandType:'loadLabware', params:{loadName:'display',location},
  result:{labwareId:id,definition:{metadata:{displayName:'Panel'},dimensions:{xDimension:123,yDimension:81,zDimension:10}}},
})

test('details are loaded once per selection, remain separate from the library index and expire on delete',async()=>{
  let changes=0
  const library=createLibrary(()=>{changes++})
  const data={commands:[light],runTimeParameters:[
    {type:'str',displayName:'Scale',choices:[{displayName:'Small',value:'S'}],default:'S'},
    {type:'int',displayName:'Count',value:0,default:1,min:0,max:10,suffix:'pcs'},
    {type:'bool',displayName:'Display',value:false,default:true},
    {type:'csv_file',displayName:'Source',file:{name:'sample.csv',id:'not-public',data:'private'}},
    {type:'csv_file',displayName:'Missing',file:null},
  ]}
  const {entry}=await library.importFile(new File([JSON.stringify({analysis:data})],'display.json'))
  assert.ok(entry.hasParameters)
  assert.ok(!JSON.stringify(library.entries).includes('sample.csv'))
  assert.equal(library.detail(entry.id),undefined)
  const before=changes
  await Promise.all([library.ensureDetails(entry.id),library.ensureDetails(entry.id)])
  const result=library.detail(entry.id)
  const [csv,missing,choice,number,flag]=result.parameters
  assert.equal(csv.value,'sample.csv')
  assert.ok(!JSON.stringify(result).includes('private'))
  assert.equal(missing.value,undefined)
  assert.equal(choice.value,undefined)
  assert.equal(choice.default,'S')
  assert.deepEqual(choice.choices,[{name:'Small',value:'S'}])
  assert.equal(number.value,0)
  assert.equal(number.min,0)
  assert.equal(number.suffix,'pcs')
  assert.equal(flag.value,false)
  assert.equal(flag.default,true)
  await library.ensureDetails(entry.id)
  assert.equal(library.detail(entry.id),result)
  assert.equal(changes,before+1)
  await library.remove(entry.id)
  assert.equal(library.detail(entry.id),undefined)
  await assert.rejects(library.ensureDetails(entry.id))
})

test('setup inventory counts later arrivals but its initial diagram omits them and respects stacks',async()=>{
  const library=createLibrary()
  const {entry,movie}=await library.importFile(new File([JSON.stringify({
    labware:[{id:'x',location:{slotName:'D3'}}],
    commands:[panel('x',{slotName:'C3'}),panel('y',{labwareId:'x'}),panel('z','offDeck'),light,panel('w',{slotName:'C2'})],
  })],'start.json'))
  await library.ensureDetails(entry.id)
  const {deck,labware}=library.detail(entry.id)
  assert.equal(labware.length,1)
  assert.equal(labware[0].quantity,4)
  assert.deepEqual(deck.items.map(i=>[i.id,i.slot]),[['x','C3'],['y','C3'],['z','offDeck']])
  assert.ok(deckSnapshot(movie,movie.duration).items.some(i=>i.id==='w'&&i.slot==='C2'))
  const demo=await library.recording('showcase')
  await library.ensureDetails('showcase')
  assert.equal(library.detail('showcase').deck.items[0].slot,'D2')
  assert.equal(deckSnapshot(demo,demo.duration).items[0].slot,'B2')
  assert.equal(deckSnapshot(demo,0).items[0].slot,'D2')
})

test('display grouping keeps lid pairs distinct, ignores stack roots and counts stored objects once',()=>{
  const definition={metadata:{displayName:'Panel'},namespace:'opentrons',version:1,parameters:{loadName:'x'}}
  const lid={metadata:{displayName:'Cover'},namespace:'custom',version:2,parameters:{loadName:'y'}}
  const cue=(commandType,result,params={})=>({command:{commandType,result,params}})
  const projection={layout:{assembly:{},initial:new Map()},cues:[
    cue('loadLabware',{definition,labwareId:'u'}),
    cue('loadLabware',{definition,labwareId:'v'}),
    cue('loadLid',{definition:lid},{location:{labwareId:'u'}}),
    cue('loadLidStack',{definition:lid,labwareIds:['y1','y2']}),
    cue('loadLabware',{definition,labwareId:'s'}),
    cue('flexStacker/setStoredLabware',{primaryLabwareDefinition:definition,storedLabware:[{primaryLabwareId:'s'}],count:1}),
    cue('flexStacker/fill',{primaryLabwareURI:'opentrons/x/1',count:2}),
    cue('loadLiquid',{},{liquidId:'2',labwareId:'x',volumeByWell:{A:0,B:0}}),
    cue('loadLiquid',{},{liquidId:'1',labwareId:'x',volumeByWell:{B:0,A:0}}),
  ]}
  const result=protocolDetails(projection,{commands:[],liquids:[
    {id:'1',displayName:'A'}, {id:'2',displayName:'B',displayColor:'#123456'}, {id:'3',displayName:'Unused'},
  ]})
  assert.deepEqual(result.labware.map(w=>[w.name,w.quantity,w.lid,w.standard]),[
    ['Panel',1,'Cover',true],['Panel',4,undefined,true],['Cover',2,undefined,false],
  ])
  assert.deepEqual(result.liquids.map(l=>l.name),['B','A',''])
  assert.equal(result.liquids[0].color,'#123456')
  assert.equal(result.liquids[2].mixed,true)
  assert.equal(result.liquids[2].description,'A, B')
})
