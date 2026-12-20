import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import hw from '../src/flex/data/hardware.ts'
import { shapeProfile } from '../src/flex/geometry/shape.ts'
import { tipBore } from '../src/flex/geometry/tipBore.ts'
import { home } from '../src/flex/motion/gantry.ts'
import { toolGeometry } from '../src/flex/motion/tips.ts'
import { createMotionView } from '../src/flex/playback/motionView.ts'

function child(parent){
  const g=new Group()
  parent.add(g)
  return g
}
const near=(v,t)=>assert.ok(Math.abs(v-t)<.0001,v+' != '+t)
const mix={volume:50,color:'#cd3232',components:{red:50},estimated:false}
const active={side:'left',labwareId:'plate',mouths:['A1'],wells:['A1'],differences:[]}
const empty={wells:new Map(),tips:{},differences:[]}
function bounds(mesh){
  const g=mesh.geometry,attr=g.attributes.position
  const vertices=Array.from(g.index.array.slice(0,g.drawRange.count),i=>new Vector3().fromBufferAttribute(attr,i))
  const range=k=>[Math.min(...vertices.map(v=>v[k]*1000)),Math.max(...vertices.map(v=>v[k]*1000))]
  return {x:range('x'),y:range('y'),z:range('z')}
}

function fixture(){
  const root=new Group(),carriage=child(child(root))
  const anchors=new Map([['extension',child(carriage)],['left',child(child(carriage))],['right',child(child(carriage))]])
  const tool=child(anchors.get('left')),plate=child(root),rack=child(root),nested=child(plate)
  nested.userData.instance='other'
  const shared=new MeshStandardMaterial()
  const shell=new Mesh(new BoxGeometry(),shared),other=new Mesh(new BoxGeometry(),shared)
  shell.castShadow=true
  shell.renderOrder=7
  plate.add(shell)
  nested.add(other)
  const body=new InstancedMesh(new BoxGeometry(),shared,96)
  body.name='tips.plain-200ul'
  hw.seatsMm.forEach(([x,y,z],i)=>body.setMatrixAt(i,new Matrix4().makeTranslation(x/1000,z/1000,-y/1000)))
  rack.add(body)
  const installed=new Map([['tool',tool],['plate',plate],['rack',rack]])
  const machine={root,anchors,installed}
  const definition={dimensions:{xDimension:22,yDimension:22,zDimension:16},
    wells:{A1:{x:7,y:6,z:3,depth:12,diameter:6,totalLiquidVolume:100}}}
  const wares=new Map([['plate',{id:'plate',instance:'plate',definition,profile:shapeProfile(definition)}],
    ['rack',{id:'rack',instance:'rack',part:'plain-200ul'}]])
  const layout={assembly:{left:{id:'tool',part:'eight1000'}},modules:new Map(),wares}
  const frame={pose:home,readers:new Map(),objects:new Map([['rack',{position:[0,0,0]}],['plate',{position:[10,20,30]}]]),
    tips:{},missing:new Map(),ejector:{}}
  const base={frame,liquid:empty}
  const view=createMotionView(machine,layout,{sample:()=>base.frame},()=>base.liquid)
  return {root,tool,rack,shell,other,plate,shared,layout,frame,base,view}
}

test('one local well batch follows the plate, shell inspection is isolated and a direct seek restores appearance',()=>{
  const {root,plate,shell,other,shared,frame,base,view}=fixture()
  const state={...empty,wells:new Map([['plate',new Map([['A1',mix]])]]),active}
  base.liquid=state
  view.apply(0)
  const liquid=plate.getObjectByName('replay-well-liquid')
  assert.ok(liquid.visible && liquid.material.depthTest)
  const {y}=bounds(liquid)
  near(y[0],3)
  near(y[1],9)
  const version=liquid.geometry.attributes.position.version
  assert.equal(shell.material,shared)
  frame.objects.set('plate',{position:[200,100,80],parentId:'rack'})
  view.apply(1,true,true)
  near(liquid.getWorldPosition(new Vector3()).y,.08)
  assert.equal(liquid.geometry.attributes.position.version,version)
  assert.notEqual(shell.material,shared)
  assert.ok(shell.material.opacity<=.2 && !shell.castShadow)
  assert.equal(other.material,shared)
  assert.equal(shared.opacity,1)
  base.liquid=empty
  view.apply(0,true,true)
  assert.equal(shell.material,shared)
  assert.equal(shell.renderOrder,7)
  assert.ok(shell.castShadow && !liquid.visible)
  base.liquid=state
  view.apply(1,true,true)
  assert.ok(liquid.visible)
  view.dispose()
  assert.equal(shell.material,shared)
  assert.equal(root.getObjectByName('replay-well-liquid'),undefined)
})

test('tip liquid uses the nozzle mount, respects air order and hides only diagnostic graphics',()=>{
  const {root,tool,rack,plate,shared,layout,frame,base,view}=fixture()
  const [a,b]=toolGeometry(layout,'left').mouths
  const matches=[{...a,index:0,appearance:'normal',entity:{id:'a'}},{...b,index:1,appearance:'ghost'}]
  const group={rack:'rack',matches,fall:3}
  frame.tips={left:group}
  const layers=[{kind:'liquid',...mix,volume:5},{kind:'air',volume:1}]
  const tips={left:new Map([['A1',layers],['B1',layers]])}
  base.liquid={...empty,tips,active,differences:[{code:'liquid-above',mouth:'A1'}]}
  view.apply(1,true,true)
  assert.ok(tool.getObjectByName('replay-tip-ghost'))
  const badge=plate.getObjectByName('replay-liquid-warning')
  assert.ok(badge && badge.material.depthTest)
  near(badge.position.y,.022)
  assert.equal(badge.material.map.image.width,128)
  assert.notEqual(tool.getObjectByName('replay-tip-normal').material,shared)
  const fluid=tool.getObjectByName('replay-tip-liquid')
  const flagged=fluid.geometry.drawRange.count
  view.apply(1,false,false)
  assert.ok(!root.getObjectByName('replay-tip-ghost') && !root.getObjectByName('replay-liquid-warning'))
  assert.equal(tool.getObjectByName('replay-tip-normal').material,shared)
  assert.equal(fluid.parent,tool.getObjectByName('replay-tips'))
  near(fluid.parent.position.y,-.003)
  const {x,y,z}=bounds(fluid)
  const bore=tipBore(rack,'plain-200ul')
  near(y[0],a.mouth[2]+bore.heightAt(1))
  near(y[1],a.mouth[2]+bore.heightAt(6))
  near((x[0]+x[1])/2,a.mouth[0])
  near((z[0]+z[1])/2,-a.mouth[1])
  assert.ok(fluid.geometry.drawRange.count<flagged)
  const version=fluid.geometry.attributes.position.version
  frame.tips.left={...group,fall:5}
  view.apply(2,false)
  near(fluid.parent.position.y,-.005)
  assert.equal(fluid.geometry.attributes.position.version,version)
  base.liquid={...empty,tips:{left:new Map([['A1',[{kind:'shortage',volume:2}]]])},active}
  view.apply(1,false)
  assert.ok(!fluid.visible)
  view.apply(1,true)
  assert.ok(fluid.visible)
  frame.tips={}
  view.apply(0)
  assert.equal(root.getObjectByName('replay-tip-liquid'),undefined)
  view.dispose()
})

test('the inferred stripe follows the liquid on both surfaces across inspection and seek',()=>{
  const {tool,plate,shell,layout,frame,base,view}=fixture()
  const [a]=toolGeometry(layout,'left').mouths
  frame.tips={left:{rack:'rack',matches:[{...a,index:0,appearance:'normal',entity:{id:'a'}}],fall:0}}
  for(const estimated of [true,false,true]){
    const row={...mix,estimated}
    base.liquid={...empty,wells:new Map([['plate',new Map([['A1',row]])]]),
      tips:{left:new Map([['A1',[{kind:'liquid',...row,volume:5}]]])},active}
    view.apply(0,true,estimated)
    assert.equal(shell.material.transparent,estimated)
    for(const mesh of [plate.getObjectByName('replay-well-liquid'),tool.getObjectByName('replay-tip-liquid')]){
      assert.ok(mesh.visible && mesh.material.depthWrite && !mesh.material.transparent)
      const g=mesh.geometry
      assert.ok(g.drawRange.count>0)
      for(const i of g.index.array.subarray(0,g.drawRange.count))
        assert.equal(g.attributes.color.getW(i)===1,estimated)
    }
  }
  view.dispose()
})

test('carry diagnostics do not duplicate well batches or hide the plate when disabled',()=>{
  const {root,plate,shell,frame,base,view}=fixture()
  base.liquid={...empty,wells:new Map([['plate',new Map([['A1',mix]])]])}
  frame.carryPreview={preview:{id:'plate',source:[10,20,30]},wire:[20,10,80],fade:0}
  view.apply(0,true)
  const liquid=plate.getObjectByName('replay-well-liquid')
  assert.ok(!shell.visible)
  assert.ok(root.getObjectByName('carry-outline').children.every(m=>m.geometry!==liquid.geometry))
  view.apply(0,false)
  assert.ok(shell.visible && liquid.visible && !root.getObjectByName('carry-outline'))
  view.apply(0,true)
  view.dispose()
  assert.ok(shell.visible && !root.getObjectByName('carry-outline'))
})
