import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, DataTexture } from 'three'
import { createGraphics } from '../src/graphics/controller.ts'
import { replaySet } from '../src/world/replaySet.ts'

const caps = {hdr:true,maxSize:8192,maxAnisotropy:16,samples:[2,4,8],nativeSamples:4,limited:false}
const view = {width:1280,height:720,dpr:1}

test('viewer quality is isolated from custom settings across preview, resize and restore',()=>{
  const g = createGraphics('web',caps,view,()=>{})
  g.set('fps',30)
  g.set('msaa',2)
  const before=g.getSettings()
  g.setReplayQuality('inherit')
  assert.equal(g.getEffectiveSettings().preset,'custom')
  assert.equal(g.previewReplayQuality('low').preset,'low')
  assert.equal(g.getReplayQuality(),'inherit')
  g.setReplayQuality('ultra')
  g.resize({...view,width:1920},{...caps,hdr:false})
  const q=g.getEffectiveSettings()
  assert.equal(q.preset,'ultra')
  assert.equal(q.fps,30)
  for(const key of ['reflection','dof','ao','peripherals']) assert.equal(q[key],false)
  assert.deepEqual(g.getSettings(),before)
  g.setPreset('balanced')
  assert.equal(g.getEffectiveSettings().preset,'ultra')
  g.setReplayQuality('inherit')
  assert.equal(g.getEffectiveSettings().preset,'balanced')
})

test('failed allocation rolls the player and renderer back to the last quality',()=>{
  let applied
  const g=createGraphics('web',caps,view,q=>{
    if(q.preset==='ultra')throw Error('allocation')
    applied=q
  })
  g.setReplayQuality('low')
  assert.throws(()=>g.setReplayQuality('broken'))
  assert.throws(()=>g.setReplayQuality('ultra'),/allocation/)
  assert.equal(g.getReplayQuality(),'low')
  assert.deepEqual(g.getEffectiveSettings(),applied)
  assert.equal(g.getSettings().preset,'high')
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
