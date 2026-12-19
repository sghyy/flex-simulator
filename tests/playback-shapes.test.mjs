// Empty display objects from an offline recording. Inspect coordinates and
// scene resources without a canvas or an external analyzer.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Raycaster, Vector3 } from 'three'
import { shapeProfile } from '../src/flex/geometry/shape.ts'
import { createShapePool } from '../src/flex/geometry/shell.ts'
import { buildLayout } from '../src/flex/playback/layout.ts'
import { createLayoutView } from '../src/flex/playback/layoutView.ts'
import { createMotionView } from '../src/flex/playback/motionView.ts'
import { makeRecording } from '../src/flex/playback/timeline.ts'

const near=(a,b,tolerance=1e-5)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b)
const face=(x,y,right,front,z)=>({backLeft:{x,y},frontRight:{x:right,y:front},z})
const block=(w,h,features)=>({schemaVersion:3,namespace:'custom',features,
  extents:{total:{backLeftBottom:{x:0,y:0,z:0},frontRightTop:{x:w,y:-h,z:12}}}})
const base=block(128,86,{slotFootprintAsChild:face(0,0,128,-86,0),
  slotFootprintAsParent:face(12,-8,112,-68,9)})
const inset={...block(44,36,{slotFootprintAsChild:face(2,-2,42,-32,1),
  slotFootprintAsParent:{...face(4,-5,34,-22,8),springDirectionalForce:'backLeftBottom'}}),
  legacyStackingOffsetWithLabware:{default:{x:4,y:1,z:2}}}
const leaf=block(12,11,{slotFootprintAsChild:face(1,-2,11,-10,2)})
const object=(labwareId,location,definition,offsetId)=>({commandType:'loadLabware',
  params:{location},result:{labwareId,definition,offsetId}})
const wait={commandType:'waitForResume',params:{},result:{}}
const move=(labwareId,newLocation)=>({commandType:'moveLabware',
  params:{labwareId,newLocation,strategy:'manualMoveWithPause'},result:{}})

test('declared v3 support centres, spring corners and local origins survive nested reverse seeks',async()=>{
  const movie=makeRecording({labwareOffsets:[{id:'shift',vector:{x:1,y:2,z:3}}],
    commands:[
      object('base',{slotName:'D1'},base,'shift'),
      object('insert',{labwareId:'base'},inset),
      wait,
      object('leaf',{labwareId:'insert'},leaf),
      move('base','offDeck'),wait,move('base',{slotName:'D2'}),wait,
    ]})
  assert.equal(movie.cues.at(-1).issue,undefined)
  const {layout,cues}=movie
  // Base belongs to a spring-loaded deck. Insert centres are (62,-38)
  // and (22,-17). Leaf aligns (1,-2) with the insert's (4,-5).
  assert.deepEqual(layout.initial.get('base').position,[1,88,3])
  assert.deepEqual(layout.initial.get('insert').position,[41,67,11])
  const root=new Group(),anchors=new Map(),installed=new Map()
  root.rotation.y=1.2
  root.position.set(1,0.35,-3)
  const child=p=>{const c=new Group();p.add(c);return c}
  const carriage=child(child(root))
  for(const name of ['left','right','extension'])
    anchors.set(name,child(name==='extension'?carriage:child(carriage)))
  for(const name of ['D1','D2'])anchors.set(name,child(root))
  const machine={root,anchors,installed}
  const parts=await createLayoutView(machine,layout)
  const view=createMotionView(machine,layout,movie.motion)
  const mesh=id=>installed.get(layout.wares.get(id).instance)
  const original=mesh('leaf')
  try {
    for(const i of [7,3,5,2,7,2,3,5,7]){
      const at=cues[i].start
      view.apply(at)
      const tree=movie.instances(at)
      assert.equal(mesh('leaf'),original)
      assert.equal(mesh('leaf').visible,i===3 || i===7)
      assert.deepEqual(tree.getLocalPose('insert'),[40,-21,8])
      if(i===2){
        assert.equal(tree.getInstance('leaf'),undefined)
        assert.equal(mesh('leaf').parent,root)
        continue
      }
      assert.equal(mesh('leaf').parent,mesh('insert'))
      assert.equal(mesh('insert').parent,mesh('base'))
      assert.deepEqual(tree.getLocalPose('leaf'),[3,-3,6])
      if(i===5)continue
      const expected=i===3?[44,64,17]:[207,62,14]
      assert.deepEqual(tree.getWorldPose('leaf'),expected)
      const p=root.worldToLocal(mesh('leaf').getWorldPosition(new Vector3()))
      ;[p.x,-p.z,p.y].forEach((v,k)=>near(1000*v,expected[k]))
    }
  }finally{view.dispose();parts.dispose()}
  assert.equal(installed.size,0)
})

test('v3 module seat uses registered interface dimensions and deck mounting uses its own plane',()=>{
  const module={commandType:'loadModule',params:{model:'magneticBlockV1',location:{slotName:'D1'}},
    result:{moduleId:'module'}}
  const layout=buildLayout([module,object('part',{moduleId:'module'},inset),
    object('second',{slotName:'D2'},inset)],{})
  assert.deepEqual(layout.initial.get('part').position,[127.75/2-22,85.75/2+17,38-1])
  assert.deepEqual(layout.initial.get('second').position,[164-2,86+2,-1])
})

test('v3 matching lid planes take precedence over a generic footprint and legacy offsets',()=>{
  const support=structuredClone(base), cover=structuredClone(inset)
  support.features.opentronsFlexTipRackLidAsParent={matingZ:9}
  cover.features.opentronsFlexTipRackLidAsChild={matingZ:1.5}
  const layout=buildLayout([object('base',{slotName:'D1'},support),
    object('cover',{labwareId:'base'},cover)],{})
  assert.deepEqual(layout.initial.get('cover').position,[0,86,10.5])
})

const tapered={dimensions:{xDimension:100,yDimension:30,zDimension:16}, wells:{
  a:{x:12,y:10,z:1,depth:12,diameter:16,geometryDefinitionId:'cone'},
  b:{x:40,y:10,z:6,depth:10,xDimension:20,yDimension:14,geometryDefinitionId:'box'},
  c:{x:65,y:10,z:4,depth:2,diameter:8,geometryDefinitionId:'cap'},
  d:{x:90,y:10,z:0,depth:10,diameter:10,geometryDefinitionId:'point'},
},innerLabwareGeometry:{
  cone:{sections:[
    {shape:'conical',topDiameter:16,bottomDiameter:12,topHeight:12,bottomHeight:8},
    {shape:'conical',topDiameter:12,bottomDiameter:4,topHeight:8,bottomHeight:0}]},
  box:{sections:[{shape:'cuboidal',topXDimension:20,topYDimension:14,
    bottomXDimension:8,bottomYDimension:6,topHeight:10,bottomHeight:0}]},
  cap:{sections:[{shape:'spherical',radiusOfCurvature:5,topHeight:2,bottomHeight:0}]},
  point:{sections:[{shape:'conical',topDiameter:10,bottomDiameter:0,topHeight:10,bottomHeight:0}]},
}}
function surface(group,x,y) {
  const ray=new Raycaster(new Vector3(x/1000,1,-y/1000),new Vector3(0,-1,0))
  ray.layers.set(1)
  return ray.intersectObject(group,true)[0]?.point.y*1000
}

test('custom section outlines form tapered walls, spherical caps and pointed floors in a single draw',()=>{
  const pool=createShapePool()
  const object=pool.create(shapeProfile(tapered))
  assert.deepEqual(object.userData.geometryNotes,[])
  assert.equal(object.children.length,1)
  const geometry=object.children[0].geometry
  assert.ok(geometry.attributes.normal.array.every(Number.isFinite))
  near(surface(object,12,10),1)
  near(surface(object,16,10),5)
  near(surface(object,19,10),11)
  near(surface(object,21,10),16)
  near(surface(object,47,10),11)
  near(surface(object,40,15),11)
  near(surface(object,65,10),4)
  near(surface(object,68,10),5,.02)
  near(surface(object,92,10),4)
  const alternative=structuredClone(tapered)
  alternative.innerLabwareGeometry.cone.sections[1].bottomDiameter=10
  const copy=pool.create(shapeProfile(alternative))
  assert.notEqual(geometry,copy.children[0].geometry)
  near(surface(copy,16,10),1)
  assert.equal(geometry,pool.create(shapeProfile(tapered)).children[0].geometry)
  pool.dispose()
})

test('a broken chain or unsupported interior falls back independently without losing the mouth',()=>{
  const changed=structuredClone(tapered)
  changed.innerLabwareGeometry.cone.sections[1].topHeight=7
  changed.innerLabwareGeometry.box.sections[0].yCount=3
  changed.wells.c.geometryDefinitionId='toString'
  const pool=createShapePool()
  const mesh=pool.create(shapeProfile(changed))
  assert.equal(mesh.userData.geometryNotes.length,3)
  near(surface(mesh,16,10),1)
  near(surface(mesh,47,10),6)
  near(surface(mesh,68,10),4)
  near(surface(mesh,92,10),4)
  pool.dispose()
})

test('flat shoulders join different sections and keep rounded mouth dimensions',()=>{
  const changed=structuredClone(tapered)
  const {cone,box}=changed.innerLabwareGeometry
  cone.sections[0].topHeight=12.003
  cone.sections[0].topDiameter=16.002
  cone.sections[0].bottomDiameter=16
  cone.sections[1].topDiameter=6
  box.sections=[
    {shape:'cuboidal',topXDimension:20,topYDimension:14,bottomXDimension:20,bottomYDimension:14,topHeight:10,bottomHeight:4},
    {shape:'cuboidal',topXDimension:10,topYDimension:14,bottomXDimension:10,bottomYDimension:14,topHeight:4,bottomHeight:0},
  ]
  const pool=createShapePool()
  const mesh=pool.create(shapeProfile(changed))
  assert.deepEqual(mesh.userData.geometryNotes,[])
  near(surface(mesh,12,10),1)
  near(surface(mesh,18,10),9)
  near(surface(mesh,20.001,10),16)
  near(surface(mesh,40,10),6)
  near(surface(mesh,47,10),10)
  pool.dispose()
})
