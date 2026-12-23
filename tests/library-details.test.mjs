import { showcase } from './fixtures/showcase.ts'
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
  assert.deepEqual(deck.items.map(i=>[i.stack,i.depth]),[['x',0],['x',1],['z',0]])
  assert.ok(deckSnapshot(movie,movie.duration).items.some(i=>i.id==='w'&&i.slot==='C2'))
  const {id}=(await library.importFile(new File([JSON.stringify(showcase.source)],showcase.filename))).entry
  const demo=await library.recording(id)
  await library.ensureDetails(id)
  assert.equal(library.detail(id).deck.items[0].slot,'D2')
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

test('LCD projects named irregular openings and declared swatches without running a recording',()=>{
  const openings = new Map([
    ['right',{x:72,y:34,width:15,height:11,round:false}],
    ['left',{x:3,y:5,width:5,height:5,round:true}],
    ['blank',{x:9,y:30,width:3,height:3,round:true}],
  ])
  const plate = {definition:{metadata:{displayName:'Shapes'},ordering:[['left'],['right']]},
    min:[-5,-2,0],max:[85,35,8],profile:{openings}}
  const initial = new Map([['a',{slot:'A4'}],['b',{slot:'D2'}],
    ['c',{offDeck:true}],['d',{offDeck:true}],['e',{parentId:'c',offDeck:true}]])
  const wares = new Map([...initial.keys()].map(id=>[id,plate]))
  const load = (liquidId,volumeByWell)=>({command:{commandType:'loadLiquid',
    params:{labwareId:'a',liquidId,volumeByWell}, result:{}}})
  const projection = {layout:{assembly:{A3:{part:'staging'}},wares,initial},
    cues:[load('r',{right:0,left:1}),load('b',{left:1}),{...load('r',{blank:1}),issue:'stop'}]}
  const result = protocolDetails(projection,{commands:[],liquids:[
    {id:'r',displayName:'Red',displayColor:'#c42100'}, {id:'b',displayName:'Blue',displayColor:'#4268ab'},
  ]})
  const [a,b,c,d,e] = result.deck.items
  assert.deepEqual(result.deck.fixtures,[{slot:'A3',part:'staging'}])
  assert.deepEqual([a.width,a.height,a.slot],[90,37,'A4'])
  assert.deepEqual(a.openings.map(({well,x,y,width,height,round})=>[well,x,y,width,height,round]),
    [['right',77,1,15,11,false],['left',8,30,5,5,true],['blank',14,5,3,3,true]])
  assert.equal(a.openings[0].fill.color,'#c42100')
  assert.equal(a.openings[0].fill.volume,0)
  assert.equal(a.openings[1].fill.mixed,true)
  assert.equal(a.openings[1].fill.volume,2)
  assert.equal(a.openings[2].fill,undefined)
  assert.equal(b.openings.some(h=>h.fill),false)
  assert.deepEqual([c.stack,d.stack,e.stack,e.depth],['c','d','c',1])
  assert.ok([...openings.values()].every(o=>!('fill' in o)))
})
