import { createLayoutView } from '../src/flex/playback/layoutView.ts'
import { createMotionView } from '../src/flex/playback/motionView.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Vector3 } from 'three'
import records from './fixtures/analyses.json' with {type:'json'}
import { makeRecording } from '../src/flex/playback/timeline.ts'
import { PlaybackClock } from '../src/flex/playback/clock.ts'

// Empty display objects. No protocol source and no dependency on the analyzer.
const event=(commandType,params={},result={})=>({commandType,params,result,status:'succeeded'})
const slot=slotName=>({slotName})
const atop=labwareId=>({labwareId})
const box={dimensions:{xDimension:115,yDimension:80,zDimension:18}}
const piece=(id,location,params={})=>event('loadLabware',{loadName:'display-piece',location},
  {labwareId:id,definition:box,...params})
const lid=(id,owner)=>event('loadLid',{loadName:'display-lid',location:atop(owner)},
  {labwareId:id,definition:{dimensions:{xDimension:114,yDimension:79,zDimension:5}}})
const move=(labwareId,newLocation)=>event('moveLabware',{labwareId,newLocation,strategy:'manualMoveWithPause'})
const pause=()=>event('waitForResume')
const scene=(commands,extra={})=>{
  const movie=makeRecording({commands,...extra})
  assert.equal(movie.cues.at(-1).issue,undefined,movie.cues.at(-1).issue)
  assert.equal(movie.cues.length,commands.length)
  return movie
}
const frames=m=>i=>m.motion.sample(m.cues[i].start).objects
const visible=map=>Array.from(map).filter(([,w])=>!w.offDeck).map(([id])=>id).sort()

test('scan later hardware up front, but reveal a replacement at its load and never from the final summary',()=>{
  const m=scene([event('home'),event('comment'),piece('first',slot('A1')),move('first','offDeck'),
    pause(),piece('second',slot('A1')),event('loadModule',{location:slot('B1'),model:'temperatureModuleV2'},{moduleId:'module'}),
    move('second','offDeck'),piece('third',slot('A1')),move('first',slot('B2'))],
    {labware:[{id:'first',location:slot('B2')}]})
  const at=frames(m)
  assert.equal(m.layout.modules.get('module'),'B1')
  assert.ok(m.layout.assembly.B1)
  assert.equal(m.layout.wares.size,3)
  assert.equal(m.layout.initial.size,1)
  assert.deepEqual(visible(at(0)),['first'])
  assert.equal(at(0).get('first').slot,'A1')
  assert.deepEqual(visible(at(4)),[])
  assert.equal(at(4).has('second'),false)
  assert.deepEqual(visible(at(5)),['second'])
  assert.deepEqual(visible(at(8)),['third'])
  assert.deepEqual(visible(m.motion.sample(m.duration).objects),['first','third'])
  assert.equal(m.motion.sample(m.duration).objects.get('first').slot,'B2')
  for(const cue of m.cues)for(const ms of [cue.start,(cue.start+cue.end)/2,cue.end]){
    const here=[...m.motion.sample(ms).objects.values()].filter(w=>w.slot==='A1'&&!w.offDeck)
    assert.ok(here.length<=1,'one occupant per slot')
  }
  const clock=new PlaybackClock(m)
  clock.play();clock.tick(0);clock.tick(1e6)
  assert.equal(clock.index,3)
  assert.deepEqual(visible(m.motion.sample(clock.time).objects),['first'])
  clock.play();clock.tick(1e6);clock.tick(2e6)
  assert.equal(clock.index,4)
  assert.deepEqual(visible(m.motion.sample(clock.time).objects),[])
  clock.step(1)
  assert.deepEqual(visible(m.motion.sample(clock.time).objects),['second'])
  clock.step(-1)
  assert.equal(m.motion.sample(clock.time).objects.has('second'),false)
})

test('a late child attaches at its current parent, preserves its height off deck and moves with the branch',()=>{
  const m=scene([piece('base',slot('D1')),move('base',slot('D2')),lid('cap','base'),
    move('base','offDeck'),lid('badge','cap'),move('base',slot('C2')),pause()])
  const at=frames(m)
  assert.equal(at(1).has('cap'),false)
  assert.deepEqual(at(2).get('cap').position,[164,0,18])
  assert.equal(at(2).get('cap').slot,'D2+')
  assert.deepEqual(visible(at(4)),[])
  assert.equal(at(4).get('badge').parentId,'cap')
  assert.deepEqual(at(6).get('badge').position,[164,107,23])
  assert.equal(at(6).get('badge').slot,'C2++')
  assert.equal(at(6).get('cap').slot,'C2+')
  assert.deepEqual(visible(at(6)),['badge','base','cap'])
  assert.deepEqual(visible(at(0)),['base'])
})

test('a hidden stack can return with its original offsets and an independent late stack appears atomically',()=>{
  const m=scene([piece('base','offDeck'),lid('cap','base'),pause(),move('base',slot('D1')),
    event('loadLidStack',{loadName:'nested',location:slot('D2')},
      {labwareIds:['x','y'],stackLabwareId:'root',definition:box}),pause()])
  const at=frames(m)
  assert.deepEqual(visible(at(0)),[])
  assert.equal(at(0).size,2)
  assert.deepEqual(at(4).get('cap').position,[0,0,18])
  assert.deepEqual(at(4).get('y').position,[164,0,18])
  assert.equal(at(4).get('y').parentId,'x')
  assert.equal(at(4).get('x').parentId,'root')
  assert.equal(m.motion.sample(m.cues[4].start-.01).objects.has('root'),false)
  assert.equal(at(4).size,5)
  assert.equal(at(0).size,2)
})

test('reload changes the existing branch offset but preserves vacancies, instance and location',()=>{
  const m=scene([piece('item',slot('D1'),{offsetId:'one'}),lid('cap','item'),
    event('setTipState',{labwareId:'item',tipWellState:'empty',wellNames:['A1']}),
    event('reloadLabware',{labwareId:'item'},{offsetId:'two'}),pause(),
    event('reloadLabware',{labwareId:'item'}),pause()],
    {labwareOffsets:[{id:'one',vector:{x:1,y:3,z:2}},{id:'two',vector:{x:3,y:1,z:6}}]})
  const at=frames(m)
  assert.deepEqual(at(0).get('cap').position,[1,3,20])
  assert.deepEqual(at(4).get('cap').position,[3,1,24])
  assert.deepEqual(at(6).get('cap').position,[0,0,18])
  assert.equal(at(6).get('item').slot,'D1')
  assert.equal(m.motion.sample(m.duration).missing.get('item').has(0),true)
  assert.equal(m.motion.sample(0).missing.size,0)
  assert.equal(m.layout.wares.size,2)
})

test('later catalogue entries do not reserve an occupied GLB slot or change the opening assembly',()=>{
  const ref=structuredClone(records.cases.find(c=>c.name==='covered').analysis)
  const [,original,cover]=ref.commands
  const id=original.result.labwareId
  const later=structuredClone(original)
  later.result.labwareId='replacement'
  const m=scene([...ref.commands,move(id,'offDeck'),pause(),later])
  const owner=m.layout.wares.get(id)
  assert.ok(owner.part)
  assert.equal(m.layout.assembly[owner.slot].id,owner.instance)
  assert.notEqual(owner.instance,m.layout.wares.get('replacement').instance)
  assert.equal(m.layout.initial.has('replacement'),false)
  assert.deepEqual(visible(frames(m)(5)),['replacement'])
  assert.equal(frames(m)(5).get(cover.result.labwareId).offDeck,true)
})

test('real Three groups hide before entry and follow the current parent on shuffled seeks without leaking',async()=>{
  const m=scene([piece('old',slot('D1')),move('old','offDeck'),pause(),piece('new',slot('D1')),
    move('new',slot('D2')),lid('cap','new'),move('new','offDeck'),move('old',slot('D1')),pause()])
  const root=new Group(), anchors=new Map(), installed=new Map()
  root.rotation.y=.5
  root.position.set(1,2,3)
  const add=p=>{const g=new Group();p.add(g);return g}
  const rig=add(add(root))
  for(const side of ['left','right','extension'])anchors.set(side,add(side==='extension'?rig:add(rig)))
  for(const name of ['D1','D2'])anchors.set(name,add(root))
  const machine={root,anchors,installed}
  const parts=await createLayoutView(machine,m.layout)
  const view=createMotionView(machine,m.layout,m.motion)
  const mesh=id=>installed.get(m.layout.wares.get(id).instance)
  const cap=mesh('cap')
  assert.ok(!mesh('new').visible&&!cap.visible)
  for(const i of [8,5,3,0,5,2,8,3,5,0]){
    view.apply(m.cues[i].start)
    root.updateMatrixWorld(true)
    assert.equal(mesh('old').visible,i===0||i===8)
    assert.equal(mesh('new').visible,i===3||i===5)
    assert.equal(cap.visible,i===5)
    if(i<5)assert.equal(cap.parent,root)
    if(i===5){
      assert.equal(cap.parent,mesh('new'))
      const p=root.worldToLocal(cap.getWorldPosition(new Vector3()))
      assert.ok(p.distanceTo(new Vector3(.164,.018,0))<1e-7)
    }
  }
  view.dispose()
  parts.dispose()
  assert.equal(installed.size,0)
  assert.equal(cap.parent,null)
})

test('failed steps cannot leak future objects or silently use a later parent',()=>{
  const m=makeRecording({commands:[event('home'),pause(),lid('bad','future'),piece('future',slot('A2'))]})
  assert.match(m.cues.at(-1).issue,/parent/)
  assert.equal(m.motion.sample(m.duration).objects.size,0)
})

const emptyRoot = (params={},result={}) => event('loadLidStack',
  {location:'systemLocation',loadName:'empty',quantity:0,...params},
  {location:'systemLocation',stackLabwareId:'anchor',labwareIds:[],definition:null,...result})

test('an empty system stack retains its identity on arrival and backward seeks without a phantom lid',()=>{
  const m=scene([pause(),emptyRoot(),pause(),move('anchor',slot('D2')),pause(),lid('cap','anchor'),pause()])
  const at=frames(m)
  assert.equal(m.layout.wares.get('anchor').anchorOnly,true)
  assert.equal(at(0).has('anchor'),false)
  assert.equal(at(2).get('anchor').offDeck,true)
  assert.equal(at(4).get('anchor').slot,'D2')
  assert.equal(at(4).size,1)
  assert.equal(at(6).get('cap').parentId,'anchor')
  assert.equal(at(2).get('anchor').offDeck,true)
  assert.equal(at(2).has('cap'),false)
})

test('only an explicit zero-count system stack can omit individual lid identities',()=>{
  const blocked=cmd=>makeRecording({commands:[pause(),cmd,pause()]}).cues.at(-1).issue
  for(const cmd of [emptyRoot({quantity:1}),emptyRoot({quantity:undefined}),
    emptyRoot({location:slot('A1')}),emptyRoot({},{location:slot('D2')}),
    emptyRoot({},{stackLabwareId:' '}),emptyRoot({},{stackLabwareId:undefined}),
    emptyRoot({},{labwareIds:undefined}),emptyRoot({},{labwareIds:null}),emptyRoot({},{labwareIds:[' ']}),
    event('loadLid',{location:'systemLocation',quantity:0},{})])
    assert.match(blocked(cmd),/^#2 · loadLid/)
  const repeated=makeRecording({commands:[emptyRoot(),emptyRoot(),pause()]})
  assert.match(repeated.cues.at(-1).issue,/^#2 · loadLidStack .*anchor/)
})
