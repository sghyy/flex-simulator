import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { home } from '../src/flex/motion/gantry.ts'
import { replayStage } from '../src/flex/playback/stage.ts'
import { InstanceTree } from '../src/flex/runtime/instances.ts'
import { spatialSnapshot } from '../src/flex/runtime/space.ts'

function group(parent,name='') {
  const node=new Group()
  node.name=name
  parent.add(node)
  return node
}

// Synthetic scene only. The root rotation and displaced holders catch
// accidental use of robot coordinates or a cached previous world matrix.
async function scene(t){
  const world=new Group(),root=group(world),carriage=group(group(root))
  world.position.set(1,2,3)
  root.rotation.y=Math.PI/2
  const anchors=new Map([['left',group(group(carriage))],['right',group(group(carriage))],['extension',group(carriage)]])
  const item=group(root),holder=group(root),block=group(holder,'mod-magnetic')
  const grip=group(anchors.get('extension'),'grip')
  const geometry=new BoxGeometry(.02,.02,.02), material=new MeshBasicMaterial()
  for(const node of [item,holder,block,group(grip,'jawLeft'),group(grip,'jawRight')])node.add(new Mesh(geometry,material))
  holder.position.x=.2
  block.position.y=.07
  const installed=new Map([['fixture',holder],['private',item],['handle',grip]])
  const layout={
    assembly:{A1:{id:'fixture'},extension:{id:'handle'}},pipettes:new Map(),
    modules:new Map([['base','A1'],['insert','A1']]),moduleParts:new Map([['insert','magnetic']]),
    wares:new Map([['plate',{instance:'private',position:[0,0,0],min:[0,0,0],max:[80,60,16],
      grip:[40,30,6],definition:{wells:{A1:{x:10,y:12,z:3,depth:11}}}}]]),
  }
  const from={position:[200,50,70],parentId:'base'},across={position:[330,110,130],held:true}
  const gone={position:[0,0,0],offDeck:true}
  const objects=ms=>ms===0?new Map():new Map([['plate',ms>=5?gone:ms===2?across:from]])
  const samples=[]
  const movie={
    layout,
    motion:{sample(ms){
      if(ms===9)throw Error('projection interrupted')
      return {pose:home,jawWidthMm:75,readers:new Map(),tips:{},ejector:{},objects:objects(ms),
        handoff:ms===3||ms===4?{id:'plate',from,to:gone,opacity:ms===3?.5:0,lift:5}:undefined}
    }},
    modules:{sample:()=>({modules:new Map()})},
    spaceAt(ms){
      samples.push(ms)
      return spatialSnapshot(new InstanceTree(objects(ms)),id=>({geometry:layout.wares.get(id)}))
    },
  }
  const stage=replayStage({
    machine:{root,anchors,installed,prepareAssembly:async()=>()=>{},syncLamps(){}},
    menu:{},bench:{prepare:async()=>({commit(){},discard(){}})},lights(){},chute(){},
  },()=>{})
  const view=await stage.mount(movie)
  t.after(async()=>{view.dispose();await stage.restore();geometry.dispose();material.dispose()})
  return {view,world,item,holder,material,samples}
}

function at(p,x,y,z){
  assert.ok(p && Object.isFrozen(p))
  assert.deepEqual(Object.keys(p),['x','y','z'])
  assert.ok(Math.hypot(p.x-x,p.y-y,p.z-z)<1e-8,JSON.stringify(p))
}

test('stage locates actual moving solids and openings, never a stale or hidden pose',async t=>{
  const {view,world,item,samples}=await scene(t)
  assert.equal(view.locate('plate'),undefined)
  assert.equal(view.locate('private'),undefined)
  view.apply(1)
  const retained=view.locate('plate')
  at(retained,.92,2.078,2.76)
  at(view.locate('plate','A1'),.938,2.084,2.79)
  assert.equal(view.locate('plate','unknown'),undefined)
  assert.equal(samples.filter(ms=>ms===1).length,1)
  for(const ms of [2,3,4,5,3,0,2,1,5,0]){
    view.apply(ms)
    if(ms===2)at(view.locate('plate','A1'),.878,2.144,2.66)
    else if(ms===3)at(view.locate('plate','A1'),.938,2.089,2.79)
    else if(ms===1)at(view.locate('plate'),.92,2.078,2.76)
    else assert.equal(view.locate('plate'),undefined)
  }
  at(retained,.92,2.078,2.76)
  view.apply(2)
  world.visible=false
  assert.equal(view.locate('plate'),undefined)
  world.visible=true
  item.children[0].visible=false
  assert.equal(view.locate('plate'),undefined)
  item.children[0].visible=true
  assert.throws(()=>view.apply(9),/interrupted/)
  assert.equal(view.locate('plate'),undefined)
  view.apply(1)
  at(view.locate('plate'),.92,2.078,2.76)
})

test('hardware focus uses the same aliases as selection and excludes nested items',async t=>{
  const {view,holder,material,samples}=await scene(t)
  view.apply(1)
  at(view.locate('base'),1,2,2.8)
  at(view.locate('fixture'),1,2,2.8)
  at(view.locate('insert'),1,2.07,2.8)
  assert.equal(view.locate('base','A1'),undefined)
  const center=view.locate('extension')
  assert.ok(center)
  view.apply(2)
  assert.deepEqual(view.locate('handle'),center)
  assert.equal(samples.length,0)
  assert.ok(view.highlight('base'))
  assert.notEqual(holder.children[1].material,material)
  assert.equal(view.highlight(),false)
  assert.equal(holder.children[1].material,material)
  holder.removeFromParent()
  assert.equal(view.locate('insert'),undefined)
  view.dispose()
  assert.equal(view.highlight('extension'),false)
  assert.equal(view.locate('extension'),undefined)
})
