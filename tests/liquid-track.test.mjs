import test from 'node:test'
import assert from 'node:assert/strict'
import {createLiquidTrack} from '../src/flex/playback/liquidTrack.ts'
import {mergeLiquid,paletteFor,splitLiquid} from '../src/flex/playback/liquids/mixture.ts'

// Only tiny display-state fixtures. No executable protocol or hardware service.
function plate(cols=12,rows=8){
  return {definition:{ordering:Array.from({length:cols},(_,c)=>
    Array.from({length:rows},(_,r)=>String.fromCharCode(65+r)+(c+1)))}}
}
const red={id:'r',displayName:'Red',displayColor:'#f00'}
const blue={id:'b',displayName:'Blue',displayColor:'#0000ff'}
const load=(id,liquidId,volumes)=>['loadLiquid',{labwareId:id,liquidId,volumeByWell:volumes}]
const at=(labwareId,wellName='A1')=>({labwareId,wellName})
const pick=(id,n,well='A1')=>['aspirate',{...at(id,well),volume:n}]
const put=(id,n,well='A1')=>['dispense',{...at(id,well),volume:n}]
const gap=n=>['airGapInPlace',{volume:n}]
const layout=(part,overrides)=>({
  assembly:{left:{part},right:{part:'single50'}},pipettes:new Map([['p','left'],['q','right']]),
  wares:new Map([['x',plate()],['y',plate()],['dense',plate(24,16)],['shared',plate(1,1)],['row',plate(12,1)]]),
  initial:new Map(['x','y','dense','row','shared'].map(id=>[id,{}])),arrivals:new Map(),...overrides,
})
function film(rows,part='single50',overrides){
  return createLiquidTrack(rows.map(([commandType,p,result],index)=>({
    index,commandType,params:{pipetteId:'p',...p},result:result??{},status:'succeeded',id:String(index),
  })),layout(part,overrides),[red,blue])
}
const well=(frame,id='x',name='A1')=>frame.wells.get(id)?.get(name)
const layers=(frame,mouth='A1',side='left')=>frame.tips[side]?.get(mouth)??[]
const summary=(...args)=>layers(...args).map(x=>[x.kind,x.volume])

test('declarations are by instance and ID, EMPTY is known zero, no early loading',()=>{
  const f=film([load('y','EMPTY',{A1:0}),load('x','r',{A1:2}),load('x','b',{A1:2}),load('x','r',{A1:4})])
  assert.equal(f.definitions.get('r').name,'Red')
  assert.equal(well(f.sample(-1,1),'y'),undefined)
  assert.equal(well(f.sample(0,1),'y').estimated,false)
  assert.equal(well(f.sample(0,1)),undefined)
  assert.equal(well(f.sample(1,0)),undefined)
  assert.equal(well(f.sample(1,1)).color,'#ff0000')
  assert.equal(well(f.sample(2,1)).color,'#800080')
  assert.deepEqual(well(f.sample(3,1)).components,{r:4,b:2})
  assert.equal(well(f.sample(3,1),'y').volume,0)
})

// Based on the 10.1.0 forAspirate tests. Source balance is limited, air is explicit.
test('a known shortage starts only after the last recorded liquid leaves the well',()=>{
  const f=film([load('x','r',{A1:2}),pick('x',3)])
  assert.deepEqual(summary(f.sample(1,.5)),[['liquid',1.5]])
  assert.deepEqual(summary(f.sample(1,1)),[['liquid',2],['shortage',1]])
  assert.equal(well(f.sample(1,1)).volume,0)
  assert.equal(well(f.sample(1,.5)).volume,.5)
  assert.deepEqual(f.change(1).differences.map(x=>[x.code,x.well,x.mouth]),[['liquid-shortage','A1','A1']])
})

test('air and liquid are separate layers, partial release counts only liquid',()=>{
  const f=film([load('x','r',{A1:6}),load('y','EMPTY',{A1:0}),pick('x',6),gap(2),put('y',4),['blowOutInPlace']])
  assert.deepEqual(summary(f.sample(4,.25)),[['liquid',6],['air',1]])
  assert.equal(well(f.sample(4,.5),'y').volume,0)
  assert.equal(well(f.sample(4,1),'y').volume,2)
  assert.deepEqual(summary(f.sample(4,1)),[['liquid',4]])
  assert.equal(well(f.sample(5,1),'y').volume,6)
  assert.deepEqual(summary(f.sample(5,1)),[])
})

test('segmented mixtures retain composition on either side of an air interval',()=>{
  const f=film([load('x','r',{A1:4}),load('x','b',{B1:2}),load('y','EMPTY',{A1:0}),
    pick('x',4),gap(1),pick('x',2,'B1'),put('y',4)])
  assert.deepEqual(summary(f.sample(5,1)),[['liquid',4],['air',1],['liquid',2]])
  assert.deepEqual(well(f.sample(6,.5),'y').components,{b:2})
  assert.deepEqual(well(f.sample(6,1),'y').components,{b:2,r:1})
  assert.deepEqual(layers(f.sample(6,1))[0].components,{r:3})
})

test('estimated baseline uses the largest prefix deficit, not total withdrawals',()=>{
  const f=film([pick('x',3),put('x',2),pick('x',5),put('x',4)])
  assert.equal(well(f.sample(-1,0)).volume,6)
  assert.equal(well(f.sample(3,1)).estimated,true)
  assert.equal(well(f.sample(3,1)).volume,4)
  assert.equal(well(f.sample(2,1)).volume,0)
  assert.equal(well(f.sample(1,1)).volume,5)
  assert.deepEqual(f.change(2).differences,[])
})

test('estimated baseline excludes air from deposits and cannot backfill declared EMPTY',()=>{
  const f=film([load('x','EMPTY',{A1:0}),pick('x',3),gap(1),put('y',4),pick('y',4)])
  assert.equal(well(f.sample(-1,1)),undefined)
  assert.equal(well(f.sample(-1,1),'y').volume,4)
  assert.deepEqual(summary(f.sample(2,1)),[['shortage',3],['air',1]])
  assert.equal(well(f.sample(3,1),'y').volume,4)
  assert.equal(f.change(1).differences.length,1)
})

test('estimated source color does not erase a declared receiver balance',()=>{
  const f=film([load('y','EMPTY',{A1:0}),pick('x',2),put('y',2),pick('y',3)])
  assert.equal(well(f.sample(-1,1),'y'),undefined)
  assert.equal(well(f.sample(2,1),'y').estimated,false)
  assert.deepEqual(summary(f.sample(3,1)),[['liquid',2],['shortage',1]])
  assert.equal(f.change(3).differences.length,1)
})

test('inferred liquid becomes visible on arrival and moves with the same ID',()=>{
  const f=film([['loadLabware'],pick('x',4),['moveLabware',{labwareId:'x'}],put('x',2)],'single50',
    {initial:new Map(),arrivals:new Map([[0,[{id:'x'}]]])})
  assert.equal(well(f.sample(-1,1)),undefined)
  assert.equal(well(f.sample(0,1)).volume,4)
  assert.equal(well(f.sample(1,0)).volume,4)
  assert.equal(well(f.sample(2,1)).volume,0)
  assert.equal(well(f.sample(3,1)).volume,2)
})

test('in-place operations retain a preceding well across waits, never across a free move',()=>{
  const f=film([load('x','r',{A1:7}),['moveToWell',at('x')],['waitForDuration'],
    ['aspirateInPlace',{volume:4},{volume:3}],['moveToCoordinates'],['dispenseInPlace',{volume:2}]])
  assert.deepEqual(f.change(3).wells,['A1'])
  assert.deepEqual(f.change(5).wells,[])
  assert.equal(well(f.sample(5,1)).volume,4)
  assert.deepEqual(summary(f.sample(5,1)),[['liquid',1]])
})

test('instrument columns share one reservoir; divide known shortage evenly',()=>{
  const f=film([load('shared','r',{A1:12}),pick('shared',2)],'eight50')
  assert.equal(f.change(1).mouths.length,8)
  assert.deepEqual(f.change(1).wells,Array(8).fill('A1'))
  for(const name of f.change(1).mouths)assert.deepEqual(summary(f.sample(1,1),name),[['liquid',1.5],['shortage',.5]])
  assert.equal(well(f.sample(1,.5),'shared').volume,4)
  assert.equal(well(f.sample(1,1),'shared').volume,0)
})

test('full array draws from twelve separate columns and deposits by individual mouth',()=>{
  const f=film([load('row','r',{A1:8}),load('row','b',{A12:8}),pick('row',1),put('x',1)],'head1000')
  assert.equal(f.change(2).mouths.length,96)
  assert.equal(new Set(f.change(2).wells).size,12)
  assert.equal(new Set(f.change(3).wells).size,96)
  assert.deepEqual(well(f.sample(3,1),'x','H1').components,{r:1})
  assert.deepEqual(well(f.sample(3,1),'x','H12').components,{b:1})
})

test('partial and dense arrays honor primary nozzle and indexing direction',()=>{
  const f=film([['configureNozzleLayout',{configurationParams:{style:'PARTIAL_COLUMN',primaryNozzle:'H1',end:'D1'}}],pick('x',1,'H1')],'eight50')
  assert.deepEqual(f.change(1).wells,['D1','E1','F1','G1','H1'])
  const g=film([pick('dense',2,'B1')],'eight50')
  assert.deepEqual(g.change(0).wells,['B1','D1','F1','H1','J1','L1','N1','P1'])
})

test('independent sides, repeated mount, and random seeks do not retain stale layers',()=>{
  const f=film([pick('x',4),['aspirate',{...at('y'),pipetteId:'q',volume:2}],['dropTip'],['pickUpTip'],gap(2)])
  const right=f.sample(1,1).tips.right
  assert.deepEqual(summary(f.sample(4,1)),[['air',2]])
  assert.deepEqual(summary(f.sample(3,1)),[])
  assert.equal(f.sample(4,1).tips.right,right)
  assert.deepEqual(summary(f.sample(0,.25)),[['liquid',1]])
  assert.deepEqual(f.sample(1,0),f.sample(0,1))
  assert.deepEqual(summary(f.sample(2,1)),[])
  assert.deepEqual(summary(f.sample(4,1),'A1','right'),[['liquid',2]])
})

test('split and merge preserve components with arbitrary file IDs and stable fallback colors',()=>{
  const parts=Object.fromEntries([['__proto__',2],['constructor',1]])
  const {source,dest}=splitLiquid(1.5,parts)
  assert.deepEqual(mergeLiquid(source,dest),parts)
  assert.equal(paletteFor([]).mix(parts).color,paletteFor([]).mix(parts).color)
  assert.equal(paletteFor([{id:'@estimated'}]).unknown,'@estimated?')
})
