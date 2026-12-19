import assert from 'node:assert/strict'
import test from 'node:test'
import { describeWare } from '../src/flex/geometry/ware.ts'
import { resolvePlacement, addressOrigin } from '../src/flex/runtime/placement.ts'
import { createActions } from '../src/flex/motion/actions.ts'

// Display-only inputs. No file, decoder, event loop, canvas or renderer.
function scene() {
  const layout={
    assembly:{extension:{id:'grip',part:'grip'}},
    wares:new Map(),modules:new Map(),moduleParts:new Map(),initial:new Map(),
    top:0,pipettes:new Map(),offsets:new Map([['offset',[1,2,3]]]),
  }
  for(const id of ['block','cover']){
    const shape=describeWare(id,id,{dimensions:{xDimension:120,yDimension:80,zDimension:12}})
    const mount=id==='block'?{kind:'area',name:'C2'}:{kind:'external'}
    const placement=resolvePlacement(layout,shape,mount)
    layout.wares.set(id,{...shape,...placement})
    if(id==='block')layout.initial.set(id,placement)
  }
  return {layout,actions:createActions(layout)}
}

test('motion composes an arrival and manual handoff without consulting the source file',()=>{
  const {layout,actions}=scene()
  actions.begin(0)
  actions.transfer({via:'manual',id:'block',mount:{kind:'area',name:'B2'}})
  const first=actions.finish()
  assert.equal(first.endState.objects.get('block').slot,'B2')
  assert.equal(first.endState.objects.has('cover'),false)
  const start=first.duration+1
  actions.begin(start)
  actions.introduce([{id:'cover',mount:{kind:'object',id:'block'},stored:false}])
  actions.transfer({via:'manual',id:'block',mount:{kind:'area',name:'D2'},offsetId:'offset'})
  const clip=actions.finish()
  const cut=clip.events.find(e=>e.kind==='release').at
  const sample=t=>actions.sample(start+t)
  for(const t of [cut,clip.duration,0,cut-1,cut+1]){
    const frame=sample(t)
    const block=frame.objects.get('block'),cover=frame.objects.get('cover')
    assert.equal(block.slot,t<cut?'B2':'D2')
    assert.equal(cover.parentId,'block')
    assert.equal(cover.slot,block.slot+'+')
    assert.deepEqual(cover.position,block.position.map((v,i)=>i===2?v+12:v))
    if(t===cut)assert.equal(frame.handoff.opacity,0)
  }
  assert.deepEqual(clip.endState.objects.get('block').position,addressOrigin('D2').map((v,i)=>v+i+1))
  assert.equal(layout.initial.get('block').slot,'C2')
  assert.equal(actions.sample(first.duration).objects.has('cover'),false)
})

test('a direct mechanical clip supports undo and repeatable reads at ownership boundaries',()=>{
  const {actions}=scene()
  const restore=actions.checkpoint()
  actions.begin(125)
  actions.transfer({via:'gripper',id:'block',mount:{kind:'area',name:'B2'}})
  const clip=actions.finish()
  const attach=clip.events.find(e=>e.kind==='attach').at
  const release=clip.events.find(e=>e.kind==='release').at
  assert.ok(attach<release)
  for(const at of [release,attach,(attach+release)/2,0,clip.duration,attach]){
    const sample=actions.sample(125+at)
    assert.deepEqual(sample,clip.sample(at))
    assert.equal(!!sample.objects.get('block').held,at>=attach&&at<release)
  }
  restore()
  assert.equal(actions.sample(125+clip.duration).objects.get('block').slot,'C2')
  assert.equal(actions.finish(),undefined)
})

test('direct millimetre targets and residual axis shifts use the same timeline',()=>{
  const {actions}=scene()
  actions.begin(0)
  actions.translate({forceDirect:true},'extension',[190,220,80])
  const here=actions.finish().endState.pose
  const next=actions.finish().duration+1
  actions.begin(next)
  actions.translate({},'extension',undefined,{axis:'x',distance:2})
  const there=actions.finish().endState.pose
  assert.deepEqual(there,{...here,x:here.x+2})
  assert.deepEqual(actions.sample(next-1).pose,here)
})
