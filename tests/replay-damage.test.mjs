import test from 'node:test'
import assert from 'node:assert/strict'
import {altered,observe,variants} from '../scripts/audit-damage.mjs'

// These tiny saved display fixtures contain only labels and waits.
function fixture(prefix,n=16){
  return {commands:Array.from({length:n},(_,i)=>({
    id:prefix+i,commandType:i%2?'comment':'waitForDuration',status:'succeeded',
    params:i%2?{message:'test '+i}:{seconds:.1},result:{},notes:[],
  }))}
}
test('damage sampling is seeded, distinct, and balances small and large input files',()=>{
  const cases=Array.from({length:6},(_,i)=>({sha256:'case'+i,data:fixture('note'+i,18+i*10)}))
  const plan=variants(cases)
  assert.equal(plan.length,540)
  assert.deepEqual(plan,variants(cases))
  assert.notDeepEqual(plan,variants(cases,540,17))
  const unique=new Set(plan.map(r=>JSON.stringify([r.sha256,r.path,r.value,r.op])))
  assert.equal(unique.size,540)
  for(const f of cases)assert.equal(plan.filter(r=>r.sha256===f.sha256).length,90)
  assert.ok(plan.some(row=>row.op==='omit'))
  assert.ok(plan.some(row=>row.op==='remove'))
  assert.ok(plan.some(row=>row.expected==='complete'))
  assert.throws(()=>variants(cases,-1))
  assert.throws(()=>variants([],1))
})

test('a structural edit can remove a row or reorder it without modifying the original',()=>{
  const data=fixture('preview',4)
  const saved=structuredClone(data)
  const swap=altered(data,{path:['commands',1],op:'swap',value:3})
  assert.equal(swap.commands[1].id,data.commands[3].id)
  const removed=altered(data,{path:['commands',1],op:'remove'})
  assert.equal(removed.commands[1].id,data.commands[2].id)
  assert.equal(observe(removed).outcome,'complete')
  removed.commands[0].params.seconds=-1
  assert.deepEqual(data,saved)
  assert.throws(()=>altered(data,{op:'omit',path:['commands',0,'absent']}))
})

test('malformed files, first-row failures, stable prefixes and harmless omissions are distinct',()=>{
  const data=fixture('point')
  const saved=structuredClone(data)
  for(const row of variants([{sha256:'preview',data}],85,19)){
    const sample=altered(data,row)
    const result=observe(sample)
    assert.equal(result.outcome,row.expected,JSON.stringify(row))
    if(typeof row.expected==='number')assert.equal(result.played,row.expected-1)
  }
  assert.deepEqual(data,saved)
  assert.equal(observe({commands:[]}).outcome,'reject')
  assert.equal(observe({commands:[{status:'failed',commandType:'comment'}]}).outcome,1)
  assert.equal(observe({commands:[...data.commands,null,...data.commands]}).outcome,data.commands.length+1)
})
