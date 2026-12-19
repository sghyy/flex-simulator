import assert from 'node:assert/strict'
import test from 'node:test'
import { makeRecording } from '../src/flex/playback/timeline.ts'
import { addRacks, setRackState } from '../src/flex/motion/tipInventory.ts'

const load = (labwareId,slotName) => ({
  commandType:'loadLabware', params:{location:{slotName},loadName:'preview-rack'},
  result:{labwareId,definition:{parameters:{isTiprack:true},dimensions:{xDimension:115,yDimension:80,zDimension:25}}},
})
const write = (tipWellState,wellNames=['A1']) => ({
  commandType:'setTipState',params:{labwareId:'rack',wellNames,tipWellState},result:{},
})
const query = {commandType:'getNextTip',params:{labwareIds:['rack'],startingTipWell:'C2'},result:{}}
const pause = {commandType:'waitForResume',params:{},result:{}}

test('only an explicit write creates a vacancy, with or without a starting position',()=>{
  for(const lookup of [false,true]) for(const vacancy of [false,true]){
    const commands=[load('rack','B1'),...(lookup?[query]:[]),...(vacancy?[write('empty')]:[]),pause]
    const movie=makeRecording({commands})
    const at=t=>movie.motion.sample(t).inventory.get('rack')
    assert.equal(movie.cues.at(-1).issue,undefined)
    assert.equal(at(0).filter(Boolean).length,96)
    const final=at(movie.duration)
    assert.equal(final.filter(Boolean).length,vacancy?95:96)
    assert.equal(final[0]===null,vacancy)
    if(vacancy) {
      const edge=movie.cues.at(-2).start
      assert.equal(at(edge-0.001)[0].state,'clean')
      assert.equal(at(edge)[0],null)
      assert.equal(at(edge+0.001)[0],null)
    }
    assert.equal(at(0)[0].state,'clean')
  }
})

test('a rack starts full at arrival, lookup and waits never imply vacancies',()=>{
  const movie=makeRecording({commands:[load('rack','B1'),query,pause,load('second','C1'),pause]})
  assert.equal(movie.cues.at(-1).issue,undefined)
  const frame=t=>movie.motion.sample(t)
  const first=frame(0).inventory.get('rack')
  assert.equal(first.length,96)
  assert.ok(first.every(v=>v.state==='clean'))
  assert.equal(frame(movie.cues[3].start-0.001).inventory.has('second'),false)
  const state=frame(movie.cues[3].start)
  assert.equal(state.inventory.get('rack'),first)
  const second=state.inventory.get('second')
  assert.equal(new Set([...first,...second].map(tip=>tip.id)).size,192)
  assert.equal(frame(0).inventory.has('second'),false)
})

test('recorded inventory writes affect only their own instants, reload preserves IDs',()=>{
  const movie=makeRecording({commands:[
    load('rack','B1'),query,write('empty',['A1','H12']),write('used'),
    {commandType:'reloadLabware',params:{labwareId:'rack'},result:{}},write('clean',['H12']),pause,
  ]})
  assert.equal(movie.cues.at(-1).issue,undefined)
  const rack=i=>movie.motion.sample(movie.cues[i].start).inventory.get('rack')
  assert.equal(rack(2)[0],null)
  assert.equal(rack(2)[95],null)
  assert.equal(rack(3)[0].state,'used')
  assert.equal(rack(4)[0].id,rack(3)[0].id)
  assert.notEqual(rack(3)[0].id,rack(0)[0].id)
  assert.equal(rack(5)[95].state,'clean')
  assert.equal(rack(5)[0].state,'used')
  assert.equal(rack(5)[1],rack(0)[1])
  assert.equal(rack(2)[95],null)
  assert.equal(movie.motion.sample(movie.duration).missing.size,0)
})

test('bad state or index cannot partially mutate past snapshots',()=>{
  const original=addRacks({inventory:new Map(),missing:new Map()},['r'])
  assert.throws(()=>setRackState(original,'r',['A1','unknown'],'empty',1))
  assert.throws(()=>setRackState(original,'r',['A1'],'unknown',2))
  assert.equal(original.inventory.get('r')[0].state,'clean')
  assert.equal(original.missing.size,0)
  const m=makeRecording({commands:[load('rack','B1'),pause,write('invalid'),write('empty')]})
  assert.match(m.cues.at(-1).issue,/#3/)
  assert.equal(m.motion.sample(m.duration).inventory.get('rack')[0].state,'clean')
})
