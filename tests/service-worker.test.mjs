import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { workerSource } from '../scripts/service-worker/build.mjs'

const scope = 'https://example.org/flex/'
const key = 'models/local/device.0123456789abcdef1234.glb'
const url = scope + key

function harness() {
  const handlers = {}
  const stored = new Map()
  const cache = {
    async keys() { return [...stored.keys()].map(url=>({url})) },
    async match(req) { return stored.get(req.url) },
    async delete(req) { stored.delete(req.url) },
    async put(req,response) { stored.set(req.url,response) },
  }
  const {script, release} = workerSource([key])
  const state = { claimed:false, promoted:false, tabs:[], downloads:0, cache, stored, release }
  const self = {
    registration:{scope},
    clients:{
      async matchAll() { return state.tabs },
      async claim() { state.claimed = true },
    },
    async skipWaiting() { state.promoted = true },
    addEventListener(type,handler) { handlers[type] = handler },
  }
  const caches = {async open(name) {
    assert.equal(name,'flex-static-v1:' + scope)
    if (state.denied) throw Error('disabled')
    return cache
  }}
  async function fetch(req,options) {
    state.downloads++
    state.options = options
    return {
      type:'basic', status:200, headers:new Headers(), clone() { return this },
      ...state.response,
    }
  }
  runInNewContext(script,{self,caches,fetch,URL})
  state.send = async (type,details={}) => {
    let response
    const pending = []
    handlers[type]({...details,waitUntil(promise){pending.push(promise)},respondWith(value){response=value}})
    await Promise.all(pending)
    return response
  }
  state.get = (options={}) => state.send('fetch',{request:{method:'GET',url,headers:new Headers(),...options}})
  return state
}

test('release identities are deterministic and change on removal or replacement', () => {
  assert.equal(workerSource(['a','b']).release,workerSource(['b','a']).release)
  assert.notEqual(workerSource(['a']).release,workerSource(['a','b']).release)
  assert.notEqual(workerSource(['a']).release,workerSource(['c']).release)
})

test('only cache same-project immutable GETs, never HTML, partial requests or private data', async () => {
  const h = harness()
  for (const options of [{method:'POST'}, {headers:new Headers({range:'bytes=0-5'})},
      {headers:new Headers({authorization:'test'})},{cache:'no-store'},
      {url:scope+'index.html'}, {url:scope+'sw.js'}, {url:scope+'settings.json'},
      {url:'https://example.org/other/'+key}, {url:url+'?v=1'}, {url:'https://other.example/'+key}])
    assert.equal(await h.get(options),undefined)
  assert.equal(h.downloads,0)
  await h.get({mode:'navigate',url:scope+'?view=1'})
  assert.equal(h.options.cache,'no-cache')
  assert.equal(h.stored.size,0)
  for (const response of [{status:404},{status:206},{redirected:true},{type:'opaque'},
    {headers:new Headers({'content-type':'text/html'})},
    {headers:new Headers({'cache-control':'no-store'})}]) {
    h.response = response
    await h.get()
    assert.equal(h.stored.size,0)
  }
})

test('write and permission failures leave the live response usable and can be retried', async () => {
  const h = harness()
  h.denied = true
  await h.send('activate')
  assert.ok(h.claimed)
  assert.equal((await h.get()).status,200)
  h.denied = false
  const put = h.cache.put
  h.cache.put = async () => { throw Error('quota') }
  assert.equal((await h.get()).status,200)
  h.cache.put = put
  const first = await h.get()
  assert.equal(await h.get(),first)
  assert.equal(h.downloads,3)
})

test('do not promote over another open tab or accept a stale release, prune on activation', async () => {
  const h = harness()
  const message = {source:{id:'new'},data:{activate:h.release}}
  h.tabs = [{url:scope,id:'new'},{url:scope,id:'old'}]
  await h.send('message',message)
  assert.equal(h.promoted,false)
  h.tabs.pop()
  await h.send('message',{...message,data:{activate:'old'}})
  assert.equal(h.promoted,false)
  await h.send('message',message)
  assert.ok(h.promoted)
  h.stored.set(url,1)
  h.stored.set(scope+'obsolete',2)
  await h.send('activate')
  assert.equal(h.stored.size,1)
  assert.ok(h.stored.has(url))
})

test('replay previews and analysis chunks load only on use and reuse fingerprinted URLs', async () => {
  const h=harness()
  await h.send('activate')
  assert.equal(h.downloads,0)
  for(const file of ['white-opaque-a12bc567.webp','pickup-b1234567.js']){
    const request={url:scope+'assets/'+file}
    await h.get(request)
    await h.get(request)
  }
  assert.equal(h.downloads,2)
  assert.equal(await h.get({url:scope+'assets/white.webp'}),undefined)
})
