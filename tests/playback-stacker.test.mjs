import { createLayoutView } from '../src/flex/playback/layoutView.ts'
import { createModuleView } from '../src/flex/playback/modulesView.ts'
import { createMotionView } from '../src/flex/playback/motionView.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hw from '../src/flex/data/hardware.ts'
import { buildModule, moduleFiles } from '../src/flex/visual/modules.ts'
import { makeRecording } from '../src/flex/playback/timeline.ts'

const world = node => node.getWorldPosition(new Vector3())
const near = (a,b) => assert.ok(a.distanceTo(b)<1e-7, a.toArray()+' != '+b.toArray())

async function fixture(movie) {
  const { layout } = movie
  const root = new Group(), installed = new Map(), anchors = new Map()
  root.position.set(0.4, 0.9, -1)
  root.rotation.y = 0.41
  const child = parent => {
    const node = new Group()
    parent.add(node)
    return node
  }
  const carriage = child(child(root))
  for (const side of ['left','right','extension']) {
    const node = child(side==='extension' ? carriage : child(carriage))
    anchors.set(side,node)
    if (side==='extension' && layout.assembly.extension) {
      const grip=child(node)
      grip.name='grip'
      for (const name of ['jawLeft','jawRight','zLift']) child(grip).name=name
      installed.set(layout.assembly.extension.id,grip)
    }
  }
  const files = new Map()
  const loader = new GLTFLoader().register(() => ({name:'NO_TEXTURES', loadTexture: async () => null}))
  for (const slot of layout.modules.values()) {
    for (const name of moduleFiles('stacker',slot)) {
      if (files.has(name)) continue
      const raw = await readFile(new URL('../public/models/local/' + name + '.glb',import.meta.url))
      const {scene,animations} = await loader.parseAsync(new Uint8Array(raw).buffer,'')
      scene.animations = animations
      files.set(name,scene)
    }
    const tower = buildModule('stacker',slot,files)
    const [x,y,z] = hw.mounts[slot]
    tower.name='stacker'
    tower.position.set(x/1000,z/1000,-y/1000)
    root.add(tower)
    installed.set(layout.assembly[slot].id,tower)
  }
  const machine={root,installed,anchors,syncLamps(){}}
  const loose = await createLayoutView(machine,layout)
  const motion = createMotionView(machine,layout,movie.motion)
  const mods = createModuleView(machine,layout,movie.modules,()=>{})
  return {
    module: slot => installed.get(layout.assembly[slot].id),
    load: id => installed.get(layout.wares.get(id).instance),
    apply(ms) { motion.apply(ms); mods.apply(ms) },
    dispose() { mods.dispose(); motion.dispose(); loose.dispose() },
  }
}

test('堆栈 GLB 先空行至料仓，送出带底座及盖的空件，夹爪跨排搬运后反向收回', async () => {
  const step=(commandType,params,result={})=>({commandType,params,result})
  const shape=zDimension=>({dimensions:{xDimension:118,yDimension:82,zDimension}})
  const load=(slotName,moduleId)=>step('loadModule',{location:{slotName},model:'flexStackerModuleV1'},{moduleId})
  const stack={primaryLabwareId:'item',adapterLabwareId:'base',lidLabwareId:'cover'}
  const movie=makeRecording({commands:[
    load('D3','source'), load('C3','destination'),
    step('flexStacker/setStoredLabware',{moduleId:'source'},{
      primaryLabwareDefinition:shape(16),adapterLabwareDefinition:shape(8),lidLabwareDefinition:shape(3),
      storedLabware:[stack], count:1,
    }),
    step('flexStacker/retrieve',{moduleId:'source'},{labwareId:'item',adapterId:'base',lidId:'cover'}),
    step('moveLabware',{labwareId:'base',newLocation:{moduleId:'destination'},strategy:'usingGripper'}),
    step('flexStacker/store',{moduleId:'destination',strategy:'automatic'},stack),
  ]})
  assert.equal(movie.cues.length,6,movie.cues.at(-1)?.issue)
  assert.equal(movie.cues.at(-1).issue,undefined)
  const [,,,out,transfer,into] = movie.cues
  const view = await fixture(movie)
  const base=view.load('base'), item=view.load('item'), cover=view.load('cover')
  const origin = view.module('D3'), destination = view.module('C3')
  const contact = node => world(node.getObjectByName('HOPPER_CONTACT_DATUM_ANCHOR'))
  const platform = node => world(node.getObjectByName('LABWARE_PLACEMENT_ORIGIN_ANCHOR'))
  const time = (cue,u)=>cue.start+(cue.end-cue.start)*u

  function sample(ms) {
    view.apply(ms)
    assert.equal(cover.parent,item)
    assert.equal(item.parent,base)
    near(cover.position,new Vector3(0,0.016,0))
    near(item.position,new Vector3(0,0.008,0))
    for (const node of [base,item,cover]) assert.equal(node.visible,ms>=movie.cues[2].start)
    return world(base)
  }
  sample(0)
  let held=false
  for (let i=0; i<=100; i++) {
    const t=time(transfer,i/100)
    sample(t)
    if (movie.motion.sample(t).objects.get('base').held) {
      held=true
      assert.equal(base.parent,view.module('extension'))
    }
  }
  assert.ok(held)
  // R10 Shuttle_transfer reaches the hopper on frame 40 of 97. Before
  // frame 39 the empty platform has not contacted the waiting carrier yet.
  for (const [cue,owner,reverse] of [[out,origin,false],[into,destination,true]]) {
    for (const frame of [0,14,38,40,50,69,85,96,97,51,39,40,40,12,75,93]) {
      const t=time(cue, reverse ? 1-frame/97 : frame/97)
      if (t===into.end) continue
      const point=sample(t)
      assert.equal(base.parent,owner)
      near(point,frame<40 ? contact(owner) : platform(owner))
    }
  }
  near(sample(into.end),contact(destination))
  near(sample(movie.cues[2].start),contact(origin))
  near(platform(destination),world(destination.getObjectByName('SHUTTLE_HOME_DATUM_ANCHOR')))
  near(sample(out.start),contact(origin))
  sample(0)
  view.dispose()
})

test('stored IDs follow the sill and the moving bottom plate across seeks, fill and empty',async()=>{
  const moduleId='tower'
  const step=(commandType,result={},params={moduleId})=>({commandType,result,params})
  const unit=primaryLabwareId=>({primaryLabwareId})
  const movie=makeRecording({commands:[
    step('loadModule',{moduleId},{model:'flexStackerModuleV1',location:{slotName:'B3'}}),
    step('flexStacker/setStoredLabware',{count:2,primaryLabwareDefinition:{
      parameters:{loadName:'plate'}, dimensions:{xDimension:118,yDimension:82,zDimension:41},
      stackingOffsetWithLabware:{plate:{x:0,y:0,z:2.75}}},storedLabware:[unit('p1'),unit('p2')]}),
    step('flexStacker/retrieve',{labwareId:'p1'}),
    step('flexStacker/store',unit('p1'),{moduleId,strategy:'automatic'}),
    step('flexStacker/empty',{count:0,removedLabware:[unit('p1'),unit('p2')]}),
    step('flexStacker/fill',{count:1,addedLabware:[unit('p3')]}),
  ]})
  const [,load,out,into,empty,fill]=movie.cues
  assert.ok(fill,movie.cues.at(-1).issue)
  const view=await fixture(movie)
  const g=view.module('B3'),a=view.load('p1'),b=view.load('p2'),c=view.load('p3')
  const sill=g.getObjectByName('HOPPER_CONTACT_DATUM_ANCHOR')
  const home=g.getObjectByName('SHUTTLE_HOME_DATUM_ANCHOR')
  for(const ms of [load.start,empty.start,fill.end,out.end,load.start,into.end-.1,out.start,fill.end]){
    view.apply(ms)
    assert.equal(c.visible,ms===fill.end)
    if(ms>=empty.start) {
      assert.equal(a.visible||b.visible,false)
      if(c.visible)near(world(c),world(sill))
    }else if(ms===out.end){
      near(world(a),world(home))
      near(world(b),world(sill))
    }else{
      near(world(a),world(sill))
      near(world(b),world(sill).add(new Vector3(0,.03825,0)))
    }
  }
  for(const cue of [out,into])for(let i=0;i<194;i++){
    view.apply(cue.start+(cue.end-cue.start)*i/194)
    assert.ok(a.visible && b.visible)
    assert.ok(a.position.y>=.031-1e-6 && a.position.y<=.140+1e-6)
    assert.ok(b.position.y>=.140-1e-6 && b.position.y-a.position.y>=.03825-1e-6)
    if(a.position.x<.3549)assert.ok(a.position.y+.1065<.14)
  }
  view.dispose()
})
