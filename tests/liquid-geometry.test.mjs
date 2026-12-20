import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Color, Group, InstancedMesh, Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hw from '../src/flex/data/hardware.ts'
import { shapeProfile } from '../src/flex/geometry/shape.ts'
import { liquidHeight } from '../src/flex/geometry/liquid.ts'
import { tipBore } from '../src/flex/geometry/tipBore.ts'
import { createLiquidBatch } from '../src/flex/geometry/liquidBatch.ts'

const near=(got,want,tolerance=1e-6)=>assert.ok(Math.abs(got-want)<tolerance,got+' != '+want)
const hole={x:7,y:6,z:3,depth:12,diameter:6,geometryDefinitionId:'wall',totalLiquidVolume:100}
function vessel(wall){
  const definition={dimensions:{xDimension:22,yDimension:22,zDimension:16},
    wells:{bad:{...hole,x:-1},A4:hole},innerLabwareGeometry:{wall}}
  return {definition,profile:shapeProfile(definition)}
}

test('opening identity survives rejected holes, geometry caching and an offset floor',()=>{
  const container=vessel()
  const {profile}=container
  assert.equal(profile.openings.get('A4'),profile.holes[0])
  assert.equal(profile.openings.has('bad'),false)
  assert.equal(profile.key,shapeProfile({...container.definition,wells:{X6:hole}}).key)
  assert.deepEqual(liquidHeight(container,'A4',25),{height:3,estimated:true})
  assert.deepEqual(liquidHeight(container,'A4',120),{height:12,estimated:true})
  assert.equal(liquidHeight(container,'absent',100),undefined)
})

test('use descending volume table when supplied, clamp only the visible range',()=>{
  const container=vessel({heightToVolumeMap:[{height:12,volume:120},{height:6,volume:20}]})
  assert.deepEqual(liquidHeight(container,'A4',70),{height:9,estimated:false})
  assert.deepEqual(liquidHeight(container,'A4',10),{height:3,estimated:false})
  assert.deepEqual(liquidHeight(container,'A4',-1),{height:0,estimated:true})
  assert.deepEqual(liquidHeight(container,'A4',125),{height:12,estimated:true})
  const invalid=vessel({heightToVolumeMap:[{height:2,volume:60},{height:6,volume:20}]})
  assert.equal(liquidHeight(invalid,'A4',50).estimated,true)
})

test('height integration includes conical, stepped cuboidal and spherical sections',()=>{
  const cone=vessel({sections:[{shape:'conical',bottomHeight:0,topHeight:12,bottomDiameter:0,topDiameter:6}]})
  const result=liquidHeight(cone,'A4',Math.PI*36/8)
  assert.equal(result.estimated,false)
  near(result.height,6)
  const stepped=vessel({sections:[
    {shape:'cuboidal',bottomHeight:2,topHeight:12,bottomXDimension:6,bottomYDimension:8,topXDimension:6,topYDimension:8},
    {shape:'cuboidal',bottomHeight:0,topHeight:2,bottomXDimension:2,bottomYDimension:3,topXDimension:2,topYDimension:3,xCount:2,yCount:2},
  ]})
  near(liquidHeight(stepped,'A4',96).height,3)
  const round=vessel({sections:[
    {shape:'conical',bottomHeight:3,topHeight:12,bottomDiameter:6,topDiameter:6},
    {shape:'spherical',bottomHeight:0,topHeight:3,radiusOfCurvature:3},
  ]})
  near(liquidHeight(round,'A4',Math.PI*18).height,3)
  near(liquidHeight(round,'A4',Math.PI*27).height,4)
})

test('batched liquid follows a variable wall, reuses storage and draws nothing when empty',()=>{
  const batch=createLiquidBatch('test')
  const paint=()=>batch.paint(7,5,[[0,0,3],[6,6,15]],24,3,9,'#418899')
  for(let i=0;i<96;i++)paint()
  batch.finish()
  const g=batch.mesh.geometry,position=g.attributes.position
  const valid=g.index.array.slice(0,g.drawRange.count)
  let top=0
  for(const i of valid){
    assert.ok(i<position.count)
    near(Math.hypot(position.getX(i)*1000-7,position.getZ(i)*1000+5),(position.getY(i)*1000-3)/4)
    top=Math.max(top,position.getY(i)*1000)
  }
  near(top,9)
  batch.reset()
  paint()
  batch.finish()
  assert.equal(batch.mesh.geometry,g)
  batch.reset()
  batch.finish()
  assert.equal(batch.mesh.visible,false)
  assert.equal(g.drawRange.count,0)
  batch.dispose()
})

test('known and estimated fills keep the same solid color and use one depth-writing batch',()=>{
  const batch=createLiquidBatch('color')
  const {mesh}=batch
  const mat=mesh.material, hue=new Color('#418899')
  assert.ok(mat.isMeshBasicMaterial && mat.vertexColors && mat.depthTest && mat.depthWrite)
  assert.ok(!mat.transparent && !mat.toneMapped && !mat.fog)
  for(let i=0;i<96;i++)batch.paint(i*9,0,[[6,6,0],[6,6,12]],24,1,9,'#418899',0,i%2===1)
  batch.finish()
  const g=mesh.geometry
  assert.equal(g.groups.length,0)
  assert.deepEqual(Object.keys(g.attributes).sort(),['color','position'])
  const {color,position}=g.attributes
  const used=new Set(g.index.array.slice(0,g.drawRange.count))
  for(const i of used) {
    const well=Math.round(position.getX(i)*1000/9)
    assert.equal(color.getW(i),well%2===1?1:0)
    near(color.getX(i),hue.r)
    near(color.getY(i),hue.g)
    near(color.getZ(i),hue.b)
  }
  assert.equal(used.size,96*24*4)
  batch.dispose()
})

test('all eight GLBs yield real inner rings from the mounted body and stop below the filter',async()=>{
  const loader=new GLTFLoader()
  for(const kind of ['plain','filter'])for(const size of [20,50,200,1000]){
    const name=kind+'-'+size+'ul'
    const bytes=await readFile(new URL('../public/models/local/tip-'+name+'.glb',import.meta.url))
    const {scene}=await loader.parseAsync(new Uint8Array(bytes).buffer,'')
    const rack=new Group()
    const [x,y,z]=hw.seatsMm[0]
    let filter=-10.5, bottom=0
    scene.updateMatrixWorld(true)
    scene.traverse(o=>{
      if(!o.isMesh)return
      const batch=new InstancedMesh(o.geometry,o.material,1)
      batch.name='tips.'+name
      batch.setMatrixAt(0,new Matrix4().makeTranslation(x/1000,z/1000,-y/1000).multiply(o.matrixWorld))
      rack.add(batch)
      const point=new Vector3()
      for(let i=0;i<o.geometry.attributes.position.count;i++){
        const h=point.fromBufferAttribute(o.geometry.attributes.position,i).applyMatrix4(o.matrixWorld).y*1000
        if(o.name.startsWith('Filter'))filter=Math.min(filter,h)
        bottom=Math.min(bottom,h)
      }
    })
    const bore=tipBore(rack,name)
    assert.ok(bore && !bore.estimated,name)
    near(bore.heightAt(0),bottom,.001)
    near(bore.heightAt(1e6),filter,.001)
    assert.ok(bore.heightAt(size/2)<bore.heightAt(size))
    assert.ok(bore.rings.every(([d])=>d>0))
    rack.children.forEach(mesh=>mesh.dispose())
  }
})
