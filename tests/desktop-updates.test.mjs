import { test } from 'node:test'
import assert from 'node:assert/strict'
import { updater, compare } from '../app-shell/updates.cjs'

const release=version=>({tag_name:'desktop-v'+version,draft:false,prerelease:false})
test('stable desktop updates compare numeric components, including a preview becoming final',()=>{
  const stable=release('0.33.10')
  for(const [current,expected] of [['0.33.9','available'],['0.33.10-preview.2','available'],
    ['0.33.10','current'],['1.0.0','ahead'],['0.34.0-preview.1','ahead']])
    assert.deepEqual(compare(current,stable),{state:expected,latest:'0.33.10'})
  for(const invalid of [{...stable,draft:true},{...stable,prerelease:true},{tag_name:'v0.34.0'},
    release('0.34.0-preview.1'),release('1.2.3/other'),release('1.02.3'),release('1.1.1?foo'),null])
    assert.throws(()=>compare('0.32.1',invalid))
})

test('desktop checks are manual, coalesced, offline-safe and use fixed destinations',async()=>{
  const urls=[]
  let calls=0
  const app=updater('0.32.1',async(url,options)=>{
    calls++
    assert.equal(url,'https://api.github.com/repos/sghyy/flex-simulator/releases/latest')
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    assert.ok(options.signal instanceof AbortSignal)
    if(calls===1) throw Error('offline')
    if(calls===2) return {ok:false}
    return Response.json({...release('0.33.0'),html_url:'https://invalid.example/'})
  },url=>urls.push(url))
  assert.equal(calls,0)
  await assert.rejects(app.check(),/offline/)
  await assert.rejects(app.check(),/unavailable/)
  app.open()
  const [result]=await Promise.all([app.check(),app.check()])
  assert.equal(result.state,'available')
  assert.equal(calls,3)
  app.open('https://invalid.example/')
  assert.deepEqual(urls,['https://github.com/sghyy/flex-simulator/releases',
    'https://github.com/sghyy/flex-simulator/releases/tag/desktop-v0.33.0'])
})

test('release notes are bounded plain text',async()=>{
  const app=updater('1.0.0-preview.1',async()=>Response.json({...release('1.0.0'),
    body:'**Release**\n'+ 'x'.repeat(500)}),()=>{})
  const result=await app.check()
  assert.equal(result.summary,'Release '+'x'.repeat(252))
})

test('daily notification is opt-in, throttled across failures and skips one version only',async()=>{
  const {dailyCheck,setEnabled,skip,enabled}=await import('../src/app/updateSchedule.ts')
  const data=new Map()
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),
  }})
  try {
    let calls=0
    const check=async()=>{calls++;return {state:'available',latest:'1.0.0'}}
    assert.equal(enabled(),false)
    assert.equal(await dailyCheck(check),undefined)
    assert.equal(calls,0)
    setEnabled(true)
    assert.equal((await dailyCheck(check)).latest,'1.0.0')
    assert.equal(await dailyCheck(check),undefined)
    assert.equal(calls,1)
    const expire=()=>data.set('flex.desktop.updates.last','1')
    skip('1.0.0')
    expire()
    assert.equal(await dailyCheck(check),undefined)
    assert.equal(calls,2)
    expire()
    assert.equal((await dailyCheck(async()=>({state:'available',latest:'1.0.1'}))).latest,'1.0.1')
    expire()
    assert.equal(await dailyCheck(async()=>{throw Error('offline')}),undefined)
    assert.equal(await dailyCheck(check),undefined)
    assert.equal(calls,2)
    expire()
    setEnabled(false)
    assert.equal(await dailyCheck(check),undefined)
    assert.equal(calls,2)
  } finally {
    if(old)Object.defineProperty(globalThis,'localStorage',old)
    else delete globalThis.localStorage
  }
})

test('desktop can skip multiple web versions and cannot advertise web or preview tags',()=>{
  assert.deepEqual(compare('1.0.1',release('1.1.0')),{state:'available',latest:'1.1.0'})
  for(const tag_name of ['web-v1.0.4','pages-v1.0.4','desktop-v1.1.0-preview.1'])
    assert.throws(()=>compare('1.0.1',{...release('1.1.0'),tag_name}))
})
