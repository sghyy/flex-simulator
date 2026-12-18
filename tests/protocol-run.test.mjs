import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { createProtocolRun } from '../src/flex/runtime/protocolRun.ts'
import { source } from './fixtures/protocol.mjs'
import { change } from '../src/flex/runtime/assembly.ts'

const flush = () => new Promise((ok) => setImmediate(ok))
function store() {
  let value
  return {
    getItem: () => value,
    setItem: (_, next) => {
      value = next
    },
  }
}
const agent = (flex = new Flex(), host = {}) => {
  const c = createProtocolRun(flex, source, host)
  return {
    ...c,
    flex,
    send: (type) => c.act({ type }),
    set: (key, value) => c.act({ type: 'set', key, value }),
  }
}

test('verify policy is read-only even for direct or repeated apply, edited setup cannot start', async () => {
  let policy = 'verify'
  const { read, send, flex } = agent(undefined, { strategy: () => policy })
  const before = flex.assembly
  await send('analyze')
  assert.equal(read().ready, false)
  await send('apply')
  await send('play')
  assert.equal(flex.assembly, before)
  policy = 'simulate'
  flex.engine.reconcile(change(before, { kind: 'set', slot: 'left', part: 'single50' }))
  await send('apply')
  assert.equal(flex.assembly.left.part, 'single50')
  assert.match(read().message, /changed/)
  await send('check')
  await send('apply')
  assert.equal(read().ready, true)
  flex.engine.observe(1)
  await send('play')
  assert.equal(read().doorOpen, true)
  assert.equal(read().phase, 'setup')
  flex.engine.observe(0)
  flex.engine.reconcile({})
  await send('play')
  assert.equal(read().ready, false)
  assert.equal(flex.engine.reserved, false)
  await send('exitSetup')
  assert.equal(read().history.length, 0)
})

test('analysis and commit are single-flight, rejection keeps original, stale loading cannot launch', async () => {
  let finish,
    attempt = 0
  const { read, send, set, flex } = agent(undefined, {
    frame: () => new Promise((resolve) => (finish = resolve)),
  })
  await set('duration', 10)
  await set('light', false)
  const waiting = send('analyze')
  assert.equal(read().phase, 'analyzing')
  const id = read().runId
  await send('analyze')
  await set('duration', 20)
  await send('apply')
  finish()
  await waiting
  assert.equal(read().runId, id)
  const initial = flex.assembly
  flex.bindLayoutCommit(async () => {
    attempt++
    await flush()
    return false
  })
  await Promise.all([send('apply'), send('apply'), send('play')])
  assert.equal(attempt, 1)
  assert.equal(read().ready, false)
  assert.equal(initial, flex.assembly)
  assert.match(read().message, /load/)
  assert.equal(read().params[1].value, 10)
  await send('exitSetup')
  assert.equal(read().steps.length, 0)
  assert.equal(read().params[1].value, 180)
})

test('analysis only runs on request; invalid parameters and stale metadata cannot launch a run', async () => {
  let calls = 0
  const flex = new Flex()
  const controller = createProtocolRun(flex, {
    ...source,
    analyze(v) {
      calls++
      return source.analyze(v)
    },
  })
  const { read, act } = controller
  const analyze = () => act({ type: 'analyze' })
  assert.equal(read().steps.length, 0)
  await act({ type: 'set', key: 'light', value: 'false' })
  await analyze()
  assert.equal(read().supported, false)
  assert.equal(calls, 0)
  await act({ type: 'reset' })
  await analyze()
  assert.equal(calls, 1)
  assert.equal(read().steps.length, 3)
  await act({ type: 'exitSetup' })
  assert.equal(read().steps.length, 0)
  assert.equal(flex.runSession, undefined)
})

test('verified and applied layouts submit identical envelopes, pause on the supplied prompt and persist once', async () => {
  for (const strategy of ['simulate', 'verify']) {
    const storage = store(), tab = store()
    const flex = new Flex(strategy === 'verify' ? change({}, { kind: 'set', slot: 'C1', part: 'shaker' }) : {})
    const { read, send, set } = agent(flex, { storage, tab, strategy: () => strategy })
    await send('pin')
    await set('light', false)
    await send('analyze')
    await send('apply')
    assert.ok(read().ready)
    const initial = flex.assembly
    await Promise.all([send('play'), send('play')])
    await flush()
    assert.equal(read().phase, 'waiting', read().message)
    assert.equal(read().message, 'Confirm indicator')
    assert.equal(flex.engine.railLights, false)
    const pending = JSON.parse(tab.getItem())
    assert.equal(pending.completed, 2)
    assert.equal(pending.runId, read().runId)
    assert.equal(read().history.length, 0)
    await send('pause')
    assert.equal(read().phase, 'waiting')
    await send('resume')
    await flush()
    assert.equal(read().phase, 'completed')
    const record = read().history[0]
    assert.equal(record.completed, record.total)
    assert.equal(record.total, 3)
    assert.equal(record.parameters.light, false)
    assert.deepEqual(flex.runSession.history.map(r => r.request), source.analyze(record.parameters).steps.map(s => s.request))
    assert.equal(flex.assembly, initial)
    assert.equal(flex.engine.reserved, false)
    assert.equal(JSON.parse(tab.getItem()), null)
    const next = agent(undefined, { storage, tab })
    assert.equal(next.read().pinned, true)
    assert.deepEqual(next.read().history, [record])
    assert.equal(next.flex.runSession, undefined)
    await send('again')
    assert.equal(read().params[0].value, false)
  }
})

test('failed projection stops advancing, reports failure, and permits a new analysis', async () => {
  const { flex, send, read } = agent()
  await send('analyze')
  await send('apply')
  const execute = flex.engine.execute.bind(flex.engine)
  flex.engine.execute = async (c, id) => {
    if (c.commandType === 'waitForDuration') throw new Error('ProjectionUnavailable')
    return execute(c, id)
  }
  await send('play')
  await flush()
  assert.equal(read().phase, 'failed')
  assert.equal(read().history.length, 1)
  assert.equal(read().history[0].error, 'ProjectionUnavailable')
  assert.equal(flex.runSession.history.at(-1).status, 'failed')
  assert.equal(flex.engine.reserved, false)
  await send('again')
  await send('analyze')
  assert.equal(read().ready, true)
})
test('reload restores interrupted as stopped exactly once and ignores unavailable storage', async () => {
  const storage = store(),
    tab = store()
  const { send } = agent(undefined, { storage, tab })
  await send('analyze')
  await send('apply')
  await send('play')
  await flush()
  for (let i = 0; i < 2; i++) {
    const next = agent(undefined, { storage, tab })
    assert.equal(next.read().history.length, 1)
    assert.equal(next.read().history[0].result, 'stopped')
    assert.equal(next.read().history[0].error, 'Interrupted')
    assert.equal(next.flex.runSession, undefined)
  }
  await send('stop')
  await flush()
  const denied = () => {
    throw new Error('restricted')
  }
  const privateMode = agent(undefined, { storage: { getItem: denied, setItem: denied } })
  await privateMode.send('pin')
  assert.ok(privateMode.read().pinned)
})
