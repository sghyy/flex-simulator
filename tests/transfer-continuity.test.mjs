import test from 'node:test'
import assert from 'node:assert/strict'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {inspectTransfers} from '../scripts/audit-transfers.mjs'

// Inert shapes, injected faults only affect sampled output in this test.
const event=(commandType,params={},result={})=>({commandType,params,result,status:'succeeded'})
const slot=slotName=>({slotName})
const piece=(id,location)=>event('loadLabware',{loadName:'display-piece',location},
  {labwareId:id,definition:{dimensions:{xDimension:115,yDimension:80,zDimension:18}}})
const lid=(id,labwareId)=>event('loadLid',{loadName:'display-lid',location:{labwareId}},
  {labwareId:id,definition:{dimensions:{xDimension:114,yDimension:79,zDimension:5}}})
const move=(newLocation,strategy='manualMoveWithPause')=>event('moveLabware',{labwareId:'base',newLocation,strategy})
function scene(){
  const movie=makeRecording({commands:[piece('base',slot('C2')),lid('cover','base'),lid('top','cover'),
    move(slot('B2'),'usingGripper'),move('offDeck'),piece('late',slot('C2')),move(slot('D1'),'manualMoveWithoutPause')]})
  assert.equal(movie.cues.find(c=>c.issue)?.issue,undefined)
  return movie
}
function inject(movie,ms,mutate){
  const original=movie.motion.sample
  return {...movie,motion:{...movie.motion,sample(t){
    const frame=original(t)
    if(ms!==t)return frame
    const clone={...frame,objects:new Map(frame.objects)}
    mutate(clone)
    return clone
  }}}
}
test('transfer audit counts branches, arrivals and both manual strategies',()=>{
  const r=inspectTransfers(scene())
  assert.equal(r.initial,3)
  assert.equal(r.arrivals,1)
  assert.equal(r.automatic,1)
  assert.equal(r.manual,2)
  assert.equal(r.offDeck,2)
  assert.equal(r.branches,6)
  assert.ok(r.poses>100)
})

test('correct endpoints cannot mask a visible jump or a broken hand-off',()=>{
  const m=scene(),c=m.cues[3]
  const s=c.segments.find(x=>x.kind==='carry')
  const ms=(s.start+s.end)/2
  const broken=(id,patch)=>inject(m,ms,f=>f.objects.set(id,{...f.objects.get(id),...patch}))
  assert.throws(()=>inspectTransfers(broken('base',{position:[0,0,0]})),/detached from jaw/)
  assert.throws(()=>inspectTransfers(broken('base',{held:false})),/holder mismatch/)
  assert.throws(()=>inspectTransfers(broken('top',{parentId:'base'})),/orphaned descendant/)
  const noLift={...c,segments:c.segments.filter(s=>s.kind!=='lift')}
  assert.throws(()=>inspectTransfers({...m,cues:m.cues.map(x=>x===c?noLift:x)}),/missing phase lift/)
})

test('visible manual relocation, missed pause and early arrivals are separate failures',()=>{
  const m=scene(),c=m.cues[4]
  const release=c.events.find(e=>e.kind==='release').at
  const visible=inject(m,release,f=>{f.handoff={...f.handoff,opacity:1}})
  assert.throws(()=>inspectTransfers(visible),/visible relocation/)
  const noPause={...m,cues:m.cues.map(x=>x===c?{...x,pause:false}:x)}
  assert.throws(()=>inspectTransfers(noPause),/manual pause flag/)
  const late=m.motion.sample(m.cues[5].start).objects.get('late')
  const early=inject(m,0,f=>f.objects.set('late',late))
  assert.throws(()=>inspectTransfers(early),/Opening presence late/)
  const blink=inject(m,m.cues[6].start,f=>f.objects.set('late',{...late,offDeck:true}))
  assert.throws(()=>inspectTransfers(blink),/Unexpected visibility change/)
})

test('explicit display offsets and disposal release allow only the recorded corrections',()=>{
  const command=move(slot('B1'),'usingGripper')
  command.params.pickUpOffset={x:0,y:0,z:2}
  command.params.dropOffset={x:0,y:0,z:5}
  const movie=makeRecording({commands:[piece('base',slot('C2')),command,move('wasteChuteLocation','usingGripper')]})
  assert.equal(movie.cues.at(-1).issue,undefined)
  const r=inspectTransfers(movie)
  assert.equal(r.automatic,2)
  assert.equal(r.transfers[1].to,'offDeck')
  const ms=r.transfers[0].release-.001
  assert.throws(()=>inspectTransfers(inject(movie,ms,f=>{
    f.objects.set('base',{...f.objects.get('base'),position:[0,0,0]})
  })),/unexplained seating jump/)
})

test('manual inventory boundaries do not act like deck hand-offs or powered shuttles',()=>{
  const moduleId='inventory',stack={primaryLabwareId:'base'}
  const movie=makeRecording({commands:[
    event('loadModule',{location:slot('D3'),model:'flexStackerModuleV1'},{moduleId}),
    event('flexStacker/setStoredLabware',{moduleId},{
      primaryLabwareDefinition:{dimensions:{xDimension:115,yDimension:80,zDimension:18}},storedLabware:[stack],count:1}),
    event('unsafe/flexStacker/manualRetrieve',{moduleId},{labwareId:'base'}),
    event('flexStacker/store',{moduleId,strategy:'manual'},stack),
  ]})
  assert.equal(movie.cues.at(-1).issue,undefined)
  const r=inspectTransfers(movie)
  assert.equal(r.stockHandoffs,2)
  assert.equal(r.shuttle,0)
  assert.equal(r.manual,0)
})
