import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry, Color, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, Texture} from 'three'
import {replayStyle} from '../src/flex/visual/replayStyle.ts'
import {createGraphics} from '../src/graphics/controller.ts'

test('Opaque playback tints each mounted tip from its actual mouth and restores shared geometry',()=>{
  const root=new Group()
  const paint=new MeshPhysicalMaterial({transmission:1,map:new Texture()})
  const tips=new InstancedMesh(new BoxGeometry(),paint,3)
  tips.userData.replayMouths=['H1','A1','D1']
  const fluid=(color)=>({kind:'liquid',color,volume:1})
  root.userData.tipContents=new Map([['A1',[fluid('#ff0000')]],['H1',[{kind:'air',volume:2},fluid('#0000ff')]]])
  const stream=new Mesh()
  stream.userData.replayLiquid=true
  stream.name='replay-tip-liquid'
  const window=new Mesh(new BoxGeometry(),paint)
  window.userData.pass=true
  const screen=new Mesh(new BoxGeometry(),paint)
  screen.userData.screen=true
  const rack=new Mesh(tips.geometry,paint)
  root.add(tips,stream,window,screen,rack)
  const view=replayStyle()
  const at=i=>{const color=new Color();tips.getColorAt(i,color);return color.getHexString()}
  assert.throws(()=>view.render(root,{style:'flat',opaque:true},()=>{
    assert.ok(tips.material instanceof MeshBasicMaterial)
    assert.deepEqual([at(0),at(1),at(2)],['0000ff','ff0000','d8e3ee'])
    assert.equal(rack.material.map,null)
    assert.equal(window.visible,false)
    assert.equal(screen.material,paint)
    assert.equal(stream.visible,false)
    throw Error('interrupted')
  }),/interrupted/)
  assert.equal(tips.instanceColor,null)
  assert.equal(tips.material,paint)
  assert.equal(rack.material,paint)
  assert.ok(window.visible&&stream.visible)
  root.userData.tipContents=undefined
  stream.userData.alerts=true
  view.render(root,{style:'white',opaque:true},()=>{
    assert.equal(at(0),'d8e3ee')
    assert.equal(rack.material.color.getHexString(),'ffffff')
    assert.ok(stream.visible)
  })
  view.render(root,{style:'studio',opaque:false},()=>{
    assert.ok(rack.material.transparent)
    assert.equal(rack.material.map,null)
    assert.equal(rack.material.color.getHexString(),'98a4b2')
  })
  view.render(root,{style:'original',opaque:false},()=>assert.equal(tips.material,paint))
  view.dispose()
})

test('Per-recording quality survives resize without entering saved defaults',()=>{
  const caps={hdr:true,samples:[2,4],maxSize:4096,maxAnisotropy:8,nativeSamples:0,limited:false}
  const g=createGraphics('web',caps,{width:800,height:600,dpr:1},()=>{},undefined,'replay')
  const initial=g.getSettings()
  g.setReplayTier('low')
  g.resize({width:1280,height:720,dpr:2})
  assert.equal(g.getEffectiveSettings().preset,'low')
  assert.equal(g.previewPreset('high').preset,'high')
  assert.deepEqual(g.getSettings(),initial)
  g.setReplayTier(undefined)
  assert.equal(g.getEffectiveSettings().preset,initial.preset)
})
