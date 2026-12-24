import test from 'node:test'
import assert from 'node:assert/strict'
import { change, serialize, presets, slots, primary, reservedBy } from '../src/flex/runtime/assembly.ts'
import { configurationRows, stackLayers } from '../src/ui/showroomLayout.ts'
import { changedPositions, planShowroomEdit as plan, showroomOptions, showroomSeats, showroomSelection } from '../src/ui/showroomSeats.ts'

const place = (state, slot, part) => plan(state,slot,part).next
const stock = {part:'filter-200ul',version:1,count:6}
const stocked = () => change(place({},'D4','stacker'),{kind:'inventory',slot:'D3',inventory:stock})

test('fourth column is directly selectable and shared plates never appear as products',()=>{
  for(const row of 'ABCD'){
    assert.deepEqual(showroomOptions({},row+'4').sort(),['stacker','staging'])
    const choices = showroomOptions({},row+'3')
    assert.ok(['temperature','magnetic','reader'].every(k=>choices.includes(k)))
    assert.ok(!choices.some(k=>/staging|stacker/i.test(k)))
    assert.equal(choices.includes('chute'),row==='D')
    assert.equal(showroomSelection({},row+'4+'),row+'4')
  }
  assert.throws(()=>plan({},'C3','stacker'))
  assert.throws(()=>plan({},'C4+','rack'))
})

test('shared plate works in either order and either half can be removed independently',()=>{
  for(const [outer,inner,model] of [
    ['stacker','chute','stackerChute'],['stacker','chuteCovered','stackerChuteCovered'],
    ['staging','chute','chuteStaging'],['staging','chuteCovered','chuteStagingCovered'],
    ['stacker','magnetic','stackerMagnetic'],['staging','magnetic','stagingMagnetic'],
  ]){
    const left = place({},'D3',inner), right = place({},'D4',outer)
    for(const edit of [plan(left,'D4',outer),plan(right,'D3',inner)]){
      assert.deepEqual(edit.removed,[])
      assert.equal(edit.next.D3.part,model)
      assert.deepEqual(configurationRows(edit.next),[{part:inner,positions:['D3']},{part:outer,positions:['D4']}])
      assert.deepEqual(showroomSeats(place(edit.next,'D3',null)),{D4:outer})
      assert.deepEqual(showroomSeats(place(edit.next,'D4',null)),{D3:inner})
    }
  }
})

test('a filled tower retains its identity, cable and tray until a conflicting choice is confirmed',()=>{
  const state = place(place(stocked(),'D4+','rack'),'D4++','lid')
  const paired = plan(state,'D3','chute')
  assert.deepEqual(paired.removed,[])
  assert.deepEqual(changedPositions(state,paired.next),['D3'])
  assert.deepEqual(paired.next.D3,{...state.D3,part:'stackerChute'})
  assert.equal(paired.next.D4,state.D4)
  assert.equal(paired.next['D4+'],state['D4+'])
  const edit = plan(paired.next,'D3','temperature')
  assert.deepEqual(edit.removed,[
    {slot:'D4',part:'stacker'}, {slot:'D4',part:'filter-200ul',count:6},
    {slot:'D4+',part:'rack'}, {slot:'D4++',part:'lid'},
  ])
  assert.deepEqual(changedPositions(paired.next,edit.next).sort(),['D3','D4'])
  assert.deepEqual(showroomSeats(edit.next),{D3:'temperature'})
  assert.deepEqual(paired.next.D3.inventory,stock)
  assert.deepEqual(plan(state,'D4','staging').removed,[{slot:'D4',part:stock.part,count:6}])
  assert.deepEqual(plan(state,'D4++',null).removed,[])
  assert.deepEqual(plan(state,'D4+',null).removed,[{slot:'D4++',part:'lid'}])
  assert.deepEqual(plan(place({},'D3','temperature'),'D4','stacker').removed,[{slot:'D3',part:'temperature'}])
})

test('both sides of a plate preserve independent stacks through save, remount and removal',()=>{
  const left = place(place(place({},'C3','adapter'),'C3+','rack'),'C3++','lid')
  const paired = place(left,'C4','staging')
  assert.equal(paired['C3+'],left.C3)
  const full = place(place(paired,'C4+','plain-200ul'),'C4++','lid')
  const saved = change({},{kind:'restore',value:serialize(full)})
  assert.deepEqual(stackLayers(saved,'C3'),['C3','C3+','C3++'])
  assert.deepEqual(stackLayers(saved,'C4+'),['C4','C4+','C4++'])
  assert.deepEqual(showroomSeats(saved),{C3:'adapter','C3+':'rack','C3++':'lid',C4:'staging','C4+':'plain-200ul','C4++':'lid'})
  assert.deepEqual(place(paired,'C4',null),left)
  const swap = plan(saved,'C4','stacker')
  assert.deepEqual(swap.removed,[])
  assert.equal(swap.next.C4,saved.C4)
  assert.deepEqual(plan(saved,'C3','magnetic').removed,[{slot:'C3+',part:'rack'},{slot:'C3++',part:'lid'}])
})

test('one confirmation covers displaced neighbours of the cycler, vacuum and dual mount',()=>{
  const occupied = place(place({},'A1','trash'),'B1','temperature')
  const pcr = plan(occupied,'A1','cycler')
  assert.deepEqual(pcr.removed,[{slot:'B1',part:'temperature'}])
  assert.deepEqual(changedPositions(occupied,pcr.next).sort(),['A1','B1'])
  assert.deepEqual(plan(pcr.next,'A1','temperature').removed,[{slot:'B1',part:'cycler'}])
  const towers = place(place({},'A4','stacker'),'B4','stacker')
  const vacuum = plan(towers,'B3','vacuum')
  assert.deepEqual(vacuum.removed.map(r=>r.slot).sort(),['A4','B4'])
  assert.deepEqual(plan(vacuum.next,'B4','staging').removed,[{slot:'A3',part:'vacuum'}])
  assert.deepEqual(plan(place({},'right','single50'),'left','head200').removed,[{slot:'right',part:'single50'}])
})

test('all root choices in all bundled layouts resolve to the chosen logical component',()=>{
  for(const name of Object.keys(presets)){
    const state = change({},{kind:'preset',name})
    for(const slot of slots) for(const part of showroomOptions(state,slot)){
      const next = plan(state,slot,part)?.next ?? state
      const key = primary(slot,part)
      assert.equal(showroomSeats(next)[reservedBy(next,key)??key],part,[name,slot,part].join(' / '))
    }
  }
})
