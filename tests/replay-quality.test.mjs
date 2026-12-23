import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, DataTexture } from 'three'
import { createPreferences } from '../src/settings.ts'
import { replaySet } from '../src/world/replaySet.ts'

const caps = {hdr:true,maxSize:8192,maxAnisotropy:16,samples:[2,4,8],nativeSamples:4,limited:false}
const view = {width:1280,height:720,dpr:1}

function preferences(mode,db=new Map(),apply=()=>{}){
  return createPreferences('web',caps,view,apply,()=>{},'en-US',()=>({
    getItem:key=>db.get(key)??null,setItem:(key,value)=>db.set(key,value),
  }),mode)
}
test('profiles, budgets, and constraints are isolated across modes and resize',()=>{
  const p=preferences('replay')
  const g=p.graphics
  assert.equal(g.getSettings().fps,30)
  assert.equal(g.getSettings().preset,'balanced')
  assert.equal(g.getEffectiveSettings().msaa,2)
  assert.equal(p.forMode('show').getSettings().preset,'ultra')
  assert.equal(p.forMode('lab').getSettings().fps,60)
  g.set('fps',90)
  g.set('msaa',2)
  assert.equal(g.previewPreset('low').preset,'low')
  assert.equal(g.getSettings().preset,'custom')
  g.setPreset('ultra')
  g.resize({...view,width:1920},{...caps,hdr:false})
  const q=g.getEffectiveSettings()
  assert.equal(q.preset,'ultra')
  assert.equal(q.fps,90)
  for(const key of ['reflection','dof','ao','peripherals']) assert.equal(q[key],false)
  assert.equal(p.forMode('show').getSettings().fps,30)
  assert.equal(p.forMode('lab').getEffectiveSettings().dof,false)
  assert.equal(p.forMode('lab').getEffectiveSettings().peripherals,true)
})

test('failed allocation rolls the player and renderer back to the last quality',()=>{
  let applied
  const p=preferences('replay',new Map(),q=>{
    if(q.preset==='ultra')throw Error('allocation')
    applied=q
  })
  const g=p.graphics
  g.setPreset('low')
  assert.throws(()=>g.setPreset('broken'))
  assert.throws(()=>g.setPreset('ultra'),/allocation/)
  assert.equal(g.getSettings().preset,'low')
  assert.deepEqual(g.getEffectiveSettings(),applied)
  assert.equal(p.forMode('lab').getSettings().preset,'high')
})

test('migrate both previous stores, save replay only and reject partial profile imports',()=>{
  const db=new Map()
  const old=preferences(undefined,db)
  old.graphics.set('msaa',2)
  old.graphics.set('fps',90)
  old.save()
  db.set('flex-simulator.replay-quality.v1.web','balanced')
  const p=preferences('replay',db)
  assert.equal(db.size,2)
  assert.equal(p.graphics.getSettings().preset,'balanced')
  assert.equal(p.graphics.getSettings().fps,90)
  p.graphics.setPreset('low')
  p.setGeneral({soundVolume:15})
  assert.ok(p.saveReplay())
  const scene=preferences('lab',db)
  assert.equal(scene.getSettings().general.soundVolume,70)
  assert.equal(scene.graphics.getSettings().preset,'custom')
  assert.equal(scene.graphics.getSettings().msaa,2)
  assert.equal(scene.forMode('replay').getSettings().preset,'low')
  scene.forMode('show').set('fps',120)
  const file=scene.exportJSON()
  const q=preferences('show')
  q.importJSON(file)
  assert.equal(q.graphics.getSettings().fps,120)
  assert.equal(q.exportJSON(),file)
  const broken=JSON.parse(file)
  broken.settings.graphics.lab.fps=999
  assert.throws(()=>q.importJSON(JSON.stringify(broken)))
  assert.equal(q.exportJSON(),file)
  q.reset()
  assert.equal(q.graphics.getSettings().fps,30)
  assert.equal(q.forMode('lab').getSettings().fps,60)
  assert.equal(q.forMode('replay').getSettings().preset,'balanced')
})
test('standalone backdrop and light probe are generated without assets',()=>{
  const group=new Group()
  const {sky,map}=replaySet(group)
  assert.ok(map instanceof DataTexture)
  assert.equal(map.image.data.byteLength,131072)
  assert.equal(sky.parent,group)
  assert.equal(group.children.length,2)
  assert.ok(group.getObjectByName('Playback shadow receiver').receiveShadow)
})

test('auto fullscreen defaults on and can be disabled independently of mode',()=>{
  const store=new Map(), menu=preferences('show',store)
  assert.equal(menu.getSettings().general.autoFullscreen,true)
  menu.setGeneral({autoFullscreen:false})
  assert.ok(menu.save())
  assert.equal(preferences('lab',store).getSettings().general.autoFullscreen,false)
  const old=JSON.parse(menu.exportJSON())
  delete old.settings.general.autoFullscreen
  menu.importJSON(JSON.stringify(old))
  assert.equal(menu.getSettings().general.autoFullscreen,true)
  old.settings.general.autoFullscreen='yes'
  assert.throws(()=>menu.importJSON(JSON.stringify(old)))
})
