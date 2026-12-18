import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPanelPreferences, parsePreferences } from '../src/flex/display/panelPreferences.ts'

test('machine settings accept only known values and survive denied or damaged storage', () => {
  const defaults=parsePreferences({})
  assert.deepEqual(parsePreferences({display:0, sleep:1, brightness:44, channel:'Alpha',
    lights:true, name:' ', protocolId:'test', live:'yes', zoom:10}),defaults)
  const prefs=createPanelPreferences()
  prefs.change({display:1,developer:true,channel:'Alpha',sleep:60,name:'Robot'})
  assert.equal(prefs.data.channel,'Alpha')
  prefs.toggle('developer')
  assert.equal(prefs.data.channel,'Stable')
  assert.equal(prefs.data.display,1)
  assert.equal(prefs.data.sleep,60)
  assert.equal(prefs.data.name,'Robot')
})

test('per-run camera copies never read or overwrite device preferences', () => {
  const stored = new Map()
  const prior=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>stored.get(key), setItem:(key,value)=>stored.set(key,value),
  }})
  try {
    const global=createPanelPreferences()
    global.change({camera:true,live:true,display:4})
    const run=createPanelPreferences({camera:true,live:true})
    run.change({camera:false,display:2})
    assert.equal(run.data.camera,false)
    assert.deepEqual(createPanelPreferences().data,global.data)
    assert.equal(stored.size,1)
    stored.set([...stored.keys()][0],'invalid')
    assert.deepEqual(createPanelPreferences().data,parsePreferences({}))
  } finally {
    if (prior) Object.defineProperty(globalThis,'localStorage',prior)
    else delete globalThis.localStorage
  }
})
