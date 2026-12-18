import assert from 'node:assert/strict'
import test from 'node:test'
import { Flex } from '../src/flex/api/flex.ts'
import { prepareAnalysis, runSequence } from '../src/flex/commands/analysis.ts'
import reference from './reference/analyses.json' with { type: 'json' }
import { change } from '../src/flex/runtime/assembly.ts'
import { checkedAnalysis } from '../src/flex/runtime/protocolCatalog.ts'

const fresh = async (flex = new Flex()) =>
  (await flex.prepareRun({ scope: 'dependencies', positions: {} })).session
const light = (on, key) => ({ commandType: 'setRailLights', params: { on }, ...(key && { key }) })
const turn = () => new Promise((done) => setImmediate(done))
const capture = { commandType: 'captureImage', params: { fileName: 'glass' } }

test('screen and direct sequences reject duplicate keys or IDs before applying the first lamp state', async () => {
  for (const duplicate of [
    { id: 'b', request: light(true, 'first') },
    { id: 'a', request: light(true, 'second') },
  ]) {
    const steps = [{ id: 'a', request: light(false, 'first') }, duplicate]
    assert.throws(() => checkedAnalysis({ analysisId: 'one', steps, layout: {} }), { name: 'InvalidAnalysis' })
    const flex = new Flex()
    const s = await fresh(flex)
    await assert.rejects(runSequence(s, steps), { name: 'InvalidAnalysis' })
    assert.ok(s.ready)
    assert.equal(flex.engine.railLights, true)
    assert.deepEqual(s.history, [])
  }
})

test('one session owns its keys; omitted keys are generated, and other runs can reuse them', async () => {
  const flex = new Flex()
  const s = await fresh(flex)
  s.start()
  await s.submit(light(false, 'a'), 'source-a')
  await assert.rejects(s.submit(light(true, 'a'), 'source-b'), { name: 'InvalidCommand' })
  await assert.rejects(s.submit(light(true, 'b'), 'source-a'), { name: 'InvalidCommand' })
  await assert.rejects(s.execute({ commandType: 'setRailLights', key: 'a', on: true }), { name: 'InvalidCommand' })
  assert.equal(flex.engine.railLights, false)
  assert.equal(s.history.length, 1)
  await s.submit(light(false, 'b'), 'source-b')
  await s.submit(light(false))
  await s.submit(light(true))
  await s.finish()
  const keys = s.history.map((r) => r.command.key)
  assert.ok(keys.every(Boolean))
  assert.equal(new Set(keys).size, 4)
  const again = await fresh(flex)
  await again.replay(s.history)
  assert.deepEqual(again.history.map((r) => r.command.key), keys)
  assert.deepEqual(again.history.map((r) => r.request), s.history.map((r) => r.request))
  assert.deepEqual(again.history.map((r) => r.sourceId), s.history.map((r) => r.sourceId))
  await assert.rejects(again.replay(s.history), { name: 'RunAlreadyStarted' })
  await assert.rejects(again.runDevice(() => again.submit(light(false))), { name: 'RunAlreadyStarted' })
  assert.equal(again.history.length, 4)
})

test('a second producer cannot join the same run or edit the validated sequence', async () => {
  const flex = new Flex()
  const session = await fresh(flex)
  const steps = [{ request: light(false) }, { request: light(true) }]
  const first = runSequence(session, steps, () => { steps[1].request.params.on = false })
  await assert.rejects(runSequence(session, steps), { name: 'RunAlreadyStarted' })
  await first
  assert.equal(session.history.length, 2)
  assert.equal(flex.engine.railLights, true)
})

async function refuses(history, flex = new Flex()) {
  const session = await fresh(flex)
  const before = flex.engine.railLights
  const log = flex.engine.history
  await assert.rejects(session.replay(history))
  assert.equal(flex.engine.railLights, before)
  assert.deepEqual(flex.engine.history, log)
  assert.deepEqual(session.history, [])
  assert.deepEqual(session.outputFiles, [])
  assert.equal(flex.engine.reserved, false)
}

test('replay rejects a malformed tail, wrong run, duplicate or out-of-order records before a valid prefix', async () => {
  const s = await fresh()
  await runSequence(s, [
    { id: 'a', request: light(false, 'first') }, { id: 'b', request: light(true, 'second') },
  ])
  for (const edit of [
    (a) => a.reverse(),
    (a) => a.push(a[0]),
    (a) => { a[1].id = a[0].id },
    (a) => { a[1].sourceId = a[0].sourceId },
    (a) => { a[1].runId = 'other-run' },
    (a) => { a[1].request.params.on = false },
    (a) => { a[1].command.key = 'first' },
    (a) => { a[1].status = 'cancelled' },
    (a) => { a[1].error = 'InvalidCommand' },
    (a) => { a[1].endedMs = -1 },
    (a) => { delete a[1].request },
  ]) {
    const history = structuredClone(s.history)
    edit(history)
    await refuses(history)
  }
})

test('replay rechecks the slot, model, instance identity and receipt of every load', async () => {
  const layout = change({}, { kind: 'set', slot: 'left', part: 'single50' })
  const flex = new Flex(layout)
  const s = await fresh(flex)
  assert.throws(() => s.bind(flex.engine.devices.at('left'), 'right'), { name: 'StaleBinding' })
  await s.runDevice(async () => {
    await s.submit(light(false))
    await s.submit({ commandType: 'loadPipette', params: { pipetteName: 'p50_single_flex', mount: 'left' } })
  })
  const again = await fresh(flex)
  await again.replay(s.history)
  assert.equal(again.bindings[0].position, 'left')
  assert.deepEqual(again.history[1].request, s.history[1].request)
  for (const incompatible of [
    { right: layout.left },
    { left: { ...layout.left, part: 'single1000' } },
    change({}, { kind: 'set', slot: 'left', part: 'single50' }),
  ]) await refuses(s.history, new Flex(incompatible))
  for (const edit of [
    (r) => { delete r.request },
    (r) => { r.receipt.pipetteId = 'unknown' },
    (r) => { r.result = 'other-instance' },
  ]) {
    const history = structuredClone(s.history)
    edit(history[1])
    await refuses(history, new Flex(layout))
  }
})

test('static assembly records preserve nested mounts and external slot identity across replay', async () => {
  for (const name of ['wares', 'covered', 'stacker']) {
    const flex = new Flex()
    const { analysis } = reference.cases.find((r) => r.name === name)
    const prepared = await prepareAnalysis(flex, analysis, 'simulate')
    await prepared.run()
    const { history } = prepared.session
    const next = await fresh(flex)
    await next.replay(history)
    assert.deepEqual(next.history.map((r) => r.request), history.map((r) => r.request))
    assert.deepEqual(next.history.map((r) => r.receipt), history.map((r) => r.receipt))
    const positions = (s) => s.bindings.map(({ instanceId, position }) => [instanceId, position])
    assert.deepEqual(positions(next), positions(prepared.session))
    const altered = structuredClone(history)
    delete altered.at(-1).request
    await refuses(altered, flex)
  }
})

test('timer and CSV references survive repeated replay and a missing source fails before any effect', async () => {
  const flex = new Flex()
  const first = await fresh(flex)
  await first.runDevice(async () => {
    await first.submit(light(false))
    const timer = await first.submit({ commandType: 'createTimer', params: { time: 0.5 } })
    const fileId = await first.submit({ commandType: 'createCSV', params: { fileName: 'log', columns: 1 } })
    await first.submit({ commandType: 'csvWriteRow', params: { fileId, rowData: ['ok'] } })
    await first.submit({ commandType: 'waitForTasks', params: { task_ids: [timer] } })
  })
  let history = first.history
  for (let i = 0; i < 2; i++) {
    const s = await fresh(flex)
    await s.replay(history)
    for (const k of [1, 2]) assert.notEqual(s.history[k].result, history[k].result)
    history = s.history
    assert.equal(history[3].request.params.fileId, history[2].result)
    assert.deepEqual(history[4].request.params.task_ids, [history[1].result])
    assert.equal(s.outputFiles[0].contents, 'ok\r\n')
  }
  for (const edit of [
    (a) => { a[1].result = 'missing' },
    (a) => { a[1].receipt.time = 7 },
    (a) => { a[2].receipt.fileId = 'other-file' },
    (a) => { a[3].request.params.fileId = 'other-file' },
    (a) => { a[3].request.params.rowData = [] },
    (a) => {
      a[4].command.taskIds = ['old']
      a[4].request.params.task_ids = ['old']
    },
  ]) {
    const bad = structuredClone(history)
    edit(bad)
    await refuses(bad)
  }
})

test('cancellation cannot land between publishing an image and committing its receipt', async () => {
  for (const afterCommit of [false, true]) {
    let resolve
    const frame = new Promise((done) => { resolve = done })
    const flex = new Flex()
    flex.bindFrameCapture(() => frame)
    const s = await fresh(flex)
    s.start()
    const pending = s.submit(capture)
    resolve(new Uint8Array([17]))
    if (afterCommit) await Promise.resolve()
    s.stop()
    if (afterCommit) {
      assert.equal(await pending, s.history[0].receipt.fileId)
      assert.equal(s.history[0].status, 'succeeded')
      assert.deepEqual(s.capturedImages.glass, new Uint8Array([17]))
    } else {
      await assert.rejects(pending, { name: 'RunStopped' })
      assert.equal(s.history[0].status, 'cancelled')
      assert.deepEqual(s.capturedImages, {})
    }
    assert.equal(flex.engine.reserved, false)
  }
})

test('resume acknowledges the prompt before a same-turn stop cancels the queued successor', async () => {
  const f = new Flex()
  const s = await fresh(f)
  s.start()
  const prompt = s.submit({ commandType: 'waitForResume', params: {} })
  const tail = s.submit(light(false))
  s.resume()
  s.stop()
  await prompt
  // Queue rejections may be observed by a producer after a frame has elapsed.
  await turn()
  await assert.rejects(tail, { name: 'RunStopped' })
  assert.deepEqual(s.history.map((r) => r.status), ['succeeded', 'cancelled'])
  assert.equal(f.engine.railLights, true)
  assert.equal(f.engine.reserved, false)
})
