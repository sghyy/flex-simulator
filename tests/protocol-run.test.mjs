import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { createProtocolRun } from '../src/flex/runtime/protocolRun.ts'
import { analyzeDemo, defaults, stageLayout } from '../src/flex/runtime/protocolCatalog.ts'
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
  const c = createProtocolRun(flex, host)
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
  await set('reps', 1)
  await set('plate_reader', false)
  const waiting = send('analyze')
  assert.equal(read().phase, 'analyzing')
  const id = read().runId
  await send('analyze')
  await set('reps', 4)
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
  assert.equal(read().steps.length, 42)
  await send('exitSetup')
  assert.equal(read().steps.length, 196)
})

test('all four cycles use stable step keys, wait explicitly and persist one outcome per attempt', async () => {
  const storage = store(),
    tab = store()
  const { read, send, flex } = agent(undefined, { storage, tab })
  await send('pin')
  await send('analyze')
  await send('apply')
  const original = flex.assembly
  const first = read()
  await Promise.all([send('play'), send('play')])
  for (let round = 0; round < 4; round++) {
    await flush()
    const v = read()
    assert.equal(v.phase, 'waiting')
    assert.equal(v.runId, first.runId)
    assert.equal(v.index, 49 * round + 43)
    const pending = JSON.parse(tab.getItem())
    assert.equal(pending.completed, v.index)
    assert.equal(pending.runId, first.runId)
    assert.equal(pending.result, 'stopped')
    assert.equal(v.history.length, 0)
    await send('pause')
    assert.equal(read().phase, 'waiting')
    await send('resume')
  }
  await flush()
  assert.equal(read().phase, 'completed')
  assert.equal(read().history[0].completed, 196)
  assert.equal(read().history[0].parameters.reps, 4)
  assert.ok(first.steps[0].key.startsWith(read().history[0].analysisId + '/'))
  assert.equal(flex.runSession.bindings.length, first.rows.length)
  assert.equal(flex.engine.reserved, false)
  assert.deepEqual(
    flex.runSession.history.map((r) => r.command.key),
    first.steps.map((s) => s.key),
  )
  assert.deepEqual(flex.assembly, original)
  assert.equal(read().hasTips, true)
  const prev = read().history[0]
  await send('again')
  assert.equal(read().phase, 'completed')
  await send('clearTips')
  await send('again')
  await send('analyze')
  assert.notEqual(read().runId, first.runId)
  assert.equal(read().ready, true)
  await send('play')
  await flush()
  await send('stop')
  await flush()
  assert.equal(read().phase, 'stopped')
  assert.equal(read().history[1], prev)
  assert.equal(read().history.length, 2)
  const next = agent(undefined, { storage, tab })
  assert.equal(next.read().pinned, true)
  assert.deepEqual(next.read().history, read().history)
  assert.equal(next.read().phase, 'idle')
})

test('verified scene and applied scene end with the same configuration on a changed branch', async () => {
  const alternate = { ...defaults, reps: 1, plate_reader: false }
  const plan = analyzeDemo(alternate)
  const snapshots = []
  for (const strategy of ['verify', 'simulate']) {
    const original = stageLayout(plan.layout, {})
    const { flex, send, set, read } = agent(new Flex(strategy === 'verify' ? original : {}), {
      strategy: () => strategy,
    })
    await set('plate_reader', false)
    await set('reps', 1)
    await send('analyze')
    assert.equal(read().ready, strategy === 'verify')
    await send('apply')
    if (strategy === 'verify') assert.equal(original, flex.assembly)
    assert.equal(flex.assembly.A3, undefined)
    await send('play')
    await flush()
    assert.equal(read().phase, 'completed')
    assert.equal(read().history[0].completed, 42)
    assert.ok(flex.runSession.history.every((r) => !r.command.commandType.startsWith('absorbanceReader')))
    snapshots.push([
      Object.entries(flex.assembly).map(([slot, item]) => [slot, item.part]),
      flex.engine.motion,
      read().elapsedMs,
    ])
  }
  assert.deepEqual(...snapshots)
})

test('a warm start shares the opening lid home and resume never adds a return', async () => {
  const { flex, send, set, read } = agent()
  await set('reps', 1)
  await send('analyze')
  await send('apply')
  const offset = { x: -80, y: -100, extension: -10, left: 0, right: 0 }
  flex.engine.observe(0, offset)
  await send('play')
  await flush()
  assert.equal(read().phase, 'waiting')
  const first = flex.engine.history[0]
  assert.equal(first.commandType, 'thermocycler/openLid')
  assert.deepEqual(first.motion.start, offset)
  assert.equal(first.motion.end.x, 0)
  assert.equal(first.motion.end.y, 0)
  const stopped = flex.engine.devices.pose
  const count = flex.engine.history.length
  await send('resume')
  await flush()
  assert.equal(read().phase, 'completed')
  const next = flex.engine.history.slice(count).find((row) => row.motion)
  assert.deepEqual(next.motion.start, stopped)
  assert.equal(next.motion.intent.kind, 'retract')
  assert.equal(flex.engine.history.filter((row) => row.commandType === 'home').length, 0)
})

test('every enabled variation terminates at its own analyzed length and restores the scene', async () => {
  const seen = new Set()
  for (const plate_reader of [false, true]) {
    for (let reps = 1; reps <= 4; reps++) {
      const { flex, send, set, read } = agent()
      await set('plate_reader', plate_reader)
      await set('reps', reps)
      await send('analyze')
      await send('apply')
      const initial = flex.assembly
      await send('play')
      await flush()
      for (let i = 0; i < (plate_reader ? reps : 0); i++) {
        assert.equal(read().phase, 'waiting')
        await send('resume')
        await flush()
      }
      assert.equal(read().phase, 'completed', read().message)
      const record = read().history[0]
      seen.add(record.analysisId)
      assert.equal(record.completed, reps * (plate_reader ? 49 : 42))
      assert.equal(record.total, read().steps.length)
      const trace = flex.engine.history
      assert.deepEqual(
        trace.map((row) => row.key),
        flex.runSession.history
          .filter((r) => r.command.commandType !== 'waitForResume')
          .map((r) => r.command.key),
      )
      const moving = trace.filter((t) => t.motion)
      const origin = (p) => p.x === 0 && p.y === 0
      assert.equal(moving[0].motion.intent.reason, 'cycler-lid')
      assert.equal(moving.filter((t) => t.motion.intent.reason === 'cycler-lifter').length, reps)
      for (let i = 1; i < moving.length; i++)
        assert.deepEqual(moving[i - 1].motion.end, moving[i].motion.start, moving[i].key)
      const returns = moving.filter(({ motion: m }) => !origin(m.start) && origin(m.end))
      assert.deepEqual(
        returns.map((t) => t.commandType),
        Array(reps).fill('thermocycler/closeLid'),
      )
      assert.ok(returns.every((t) => t.motion.intent.kind === 'home'))
      assert.equal(trace.filter((t) => t.params.contact === 'mesh-mouth').length, 9 * reps)
      assert.equal(trace.filter((t) => t.params.contact === 'hover:obstructed').length, 3 * reps)
      assert.deepEqual(flex.assembly, initial)
      assert.equal(flex.engine.reserved, false)
    }
  }
  assert.equal(seen.size, 8)
})

test('failed projection stops advancing, reports failure, and permits a new analysis', async () => {
  const { flex, send, read } = agent()
  await send('analyze')
  await send('apply')
  const execute = flex.engine.execute.bind(flex.engine)
  flex.engine.execute = async (c, id) => {
    if (c.commandType === 'moveLabware') throw new Error('ProjectionUnavailable')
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
