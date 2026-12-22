import assert from 'node:assert/strict'
import { test } from 'node:test'
import { statSync } from 'node:fs'
import { canPrefetch, idleModels, idleLimit, modelPrefetch } from '../src/world/modelPrefetch.ts'

test('background activity respects connection preferences and a measured idle budget', () => {
  assert.ok(canPrefetch(undefined))
  assert.ok(canPrefetch({ effectiveType: '4g' }))
  for (const effectiveType of ['slow-2g', '2g', '3g']) assert.ok(!canPrefetch({ effectiveType }))
  assert.ok(!canPrefetch({ saveData: true }))
  const total = idleModels.reduce((n,k) =>
    n + statSync(new URL('../public/models/local/' + k + '.glb', import.meta.url)).size, 0)
  assert.ok(total <= idleLimit)
})

test('idle requests run serially, skip missing, expensive or loaded items and stop on interaction', async () => {
  let idle = true
  const reads = []
  const q = modelPrefetch({big:20, loaded:1, a:1,b:1}, async key => {
    reads.push(key)
    idle = false
    return new ArrayBuffer(1)
  }, key => key === 'loaded')
  await q.start(['big','unknown','loaded','a','b'], 2, () => idle)
  assert.deepEqual(reads,['a'])
  await q.start(['a','a','b'], 1, () => true)
  assert.deepEqual(reads,['a'])
  assert.equal((await q.take('a')).byteLength,1)
  assert.equal(q.take('a'), undefined)
})

test('a demand takes ownership even while the background download is in flight', async () => {
  const {promise,resolve} = Promise.withResolvers()
  let signal
  const q = modelPrefetch({a:1,b:1}, (key,s) => {
    assert.equal(key,'a')
    signal = s
    return promise
  }, () => false)
  const run = q.start(['a','b'], 2, () => true)
  const claimed = q.take('a')
  q.cancel()
  assert.equal(signal.aborted,false)
  const buffer = new ArrayBuffer(1)
  resolve(buffer)
  assert.equal(await claimed,buffer)
  await run
})

test('rapid reselection aborts obsolete work and failures remain retryable', async () => {
  let attempts = 0, aborted = false
  const q = modelPrefetch({a:1,b:1}, async (key,signal) => {
    if (key === 'a') return new Promise((_,reject) => {
      signal.addEventListener('abort',() => { aborted = true; reject(Error('aborted')) })
    })
    if (!attempts++) throw Error('temporary')
    return new ArrayBuffer(1)
  }, () => false)
  await Promise.all([q.start(['a','b'],2,()=>true), q.start(['b'],1,()=>true)])
  assert.ok(aborted)
  assert.equal(q.take('b'),undefined)
  await q.start(['b'],1,()=>true)
  assert.ok(await q.take('b'))
})
