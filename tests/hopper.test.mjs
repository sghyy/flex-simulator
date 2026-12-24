import test from 'node:test'
import assert from 'node:assert/strict'
import { change, serialize, localMm } from '../src/flex/runtime/assembly.ts'
import { hopperLimits, hopperProfiles, stackCapacity } from '../src/flex/runtime/hopper.ts'
import { labwareModel } from '../src/flex/geometry/labwareLibrary.ts'

const set=(s,slot,part)=>change(s,{kind:'set',slot,part})
const stock=(s,slot,inventory)=>change(s,{kind:'inventory',slot,inventory})
const tower=set({},'A3','stacker')
const rack={part:'filter-200ul',count:6,version:1}
test('shared-data profiles match local assets, admit full loads, reject one more and malformed imports',()=>{
  assert.equal(stackCapacity(106.51,0),0)
  assert.equal(stackCapacity(41,2.75),15)
  for(const {part,version,max,pitch,height} of hopperProfiles) {
    assert.equal(labwareModel(part)?.version,version)
    assert.ok(height+(max-1)*pitch<=hopperLimits.fill)
    assert.ok(height+max*pitch>hopperLimits.fill)
    for(const count of [1,max-1,max]) {
      const inventory={part,version,count}
      const layout=stock(tower,'A3',inventory)
      assert.deepEqual(change({},{kind:'restore',value:serialize(layout)}).A3.inventory,inventory)
      assert.equal(layout.A3.id,tower.A3.id)
    }
    for(const count of [0,-1,1.2,max+1,'3',NaN])assert.throws(()=>stock(tower,'A3',{part,version,count}))
  }
  for(const bad of [null,{}, {...rack,version:2},{...rack,part:'trash'},{...rack,lid:false}]){
    const file=JSON.parse(serialize(tower))
    file.hardware.A3.inventory=bad
    assert.throws(()=>change({},{kind:'restore',value:JSON.stringify(file)}))
  }
  assert.throws(()=>stock(set({},'A3','trash'),'A3',rack))
})
test('four independent hoppers, a separate seventh rack and unchanged interface on combined fixtures',()=>{
  let s={}
  for(const row of 'ABCD')s=stock(set(s,row+'3','stacker'),row+'3',rack)
  s=set(s,'A4',rack.part)
  s=set(s,'A4+','lid')
  assert.deepEqual(localMm(s,'A4'),[161,0,31])
  assert.deepEqual(localMm(s,'A4+'),[0,0,84.75])
  const next=stock(s,'B3',undefined)
  assert.equal(next.B3.inventory,undefined)
  for(const slot of ['A3','C3','D3'])assert.equal(next[slot].inventory.count,6)
  const combined=set(next,'D3','stackerChute')
  assert.deepEqual(combined.D3.inventory,rack)
  const restored=change({},{kind:'restore',value:serialize(combined)})
  assert.deepEqual(restored.D3.inventory,rack)
  assert.equal(restored['A4+'].part,'lid')
})
