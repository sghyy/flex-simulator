import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
const target = { positions: { B1: 'cycler' } }
const create = async () => {
  const flex = new Flex()
  const { session } = await flex.prepareRun(target, 'simulate')
  return { flex, session }
}
const turn = () => new Promise((done) => setImmediate(done))
test('one run owns a persistent device while live and expired handles cannot dispatch', async () => {
  const { flex, session } = await create()
  const ctx = session.start()
  const mod = ctx.load_module('thermocyclerModuleV2')
  assert.notEqual(mod, flex.deck.B1.module)
  assert.equal(mod.id, flex.deck.B1.module.id)
  assert.equal(ctx.load_module('thermocyclerModuleV2'), mod)
  assert.equal(session.bindings.length, 1)
  assert.throws(() => session.start(), { name: 'RunAlreadyStarted' })
  assert.throws(() => flex.engine.reconcile({}), { name: 'DeviceBusy' })
  await assert.rejects(flex.prepareRun(target), { name: 'DeviceBusy' })
  await assert.rejects(flex.robot.home(), { name: 'DeviceBusy' })
  await mod.close_lid()
  assert.equal(session.status, 'running')
  await session.finish()
  assert.equal(session.status, 'completed')
  assert.deepEqual(ctx.loaded_modules, {})
  assert.equal(flex.deck.B1.module.lid_position, 'closed')
  const second = (await flex.prepareRun(target)).session
  await second.run(async (next) => {
    await assert.rejects(mod.open_lid())
    assert.deepEqual(next.loaded_modules, {})
    await next.load_module('thermocyclerModuleV2').open_lid()
  })
  assert.equal(flex.deck.B1.module.lid_position, 'open')
  assert.notEqual(session.id, second.id)
})
test('stale prepared snapshot cannot start after replacement, undo, or republishing', async () => {
  const { flex, session } = await create()
  const previous = flex.assembly
  flex.engine.reconcile({})
  flex.engine.reconcile(previous)
  assert.throws(() => session.start(), { name: 'StaleLayout' })
  const a = await flex.prepareRun(target)
  const b = await flex.prepareRun(target)
  assert.equal(a.session.status, 'stale')
  assert.ok(b.session.ready)
})
test('waiting resumes once, stop rejects the queue and releases all owners', async () => {
  const { session, flex } = await create()
  session.start()
  const prompt = session.execute({ commandType: 'waitForResume', message: 'Review' })
  assert.equal(session.prompt, 'Review')
  const later = session.context.home()
  assert.equal(session.history.at(-1).status, 'queued')
  session.resume()
  await Promise.all([prompt, later])
  assert.deepEqual(
    session.history.map((r) => r.status),
    ['succeeded', 'succeeded'],
  )
  const block = session.execute({ commandType: 'waitForResume' })
  const tail = session.execute({ commandType: 'home' })
  const end = session.finish()
  session.stop()
  for (const p of [block, tail, end]) await assert.rejects(p, { name: 'RunStopped' })
  assert.equal(session.status, 'stopped')
  assert.equal(flex.engine.reserved, false)
  assert.deepEqual(
    session.history.slice(-2).map((r) => r.status),
    ['cancelled', 'cancelled'],
  )
  assert.throws(() => session.start())
})
test('paused queue does not launch and invalid actions fail the run without false success', async () => {
  const { session } = await create()
  session.start()
  session.pause()
  const queued = session.execute({ commandType: 'unsupported' })
  const tail = session.execute({ commandType: 'home' })
  await turn()
  assert.equal(session.history[0].status, 'queued')
  session.resume()
  await assert.rejects(queued, { name: 'UnsupportedCommand' })
  await assert.rejects(tail)
  assert.equal(session.status, 'failed')
  assert.deepEqual(
    session.history.map((r) => r.status),
    ['failed', 'cancelled'],
  )
})
test('stop interrupts an unresolved producer and ignores late completion', async () => {
  const { session, flex } = await create()
  let release
  const hold = new Promise((done) => (release = done))
  const result = session.run(async (ctx) => {
    await hold
    await ctx.home()
  })
  await turn()
  session.stop()
  await assert.rejects(result, { name: 'RunStopped' })
  const next = await flex.prepareRun(target)
  await next.session.run(async () => {
    release()
    await turn()
  })
  assert.equal(flex.engine.history.length, 0)
})
test('run log is complete past the short interactive history limit', async () => {
  const { session } = await create()
  await session.run((ctx) => Promise.all(Array.from({ length: 600 }, () => ctx.home())))
  assert.equal(session.history.length, 600)
  assert.equal(new Set(session.history.map((row) => row.id)).size, 600)
  assert.ok(session.history.every((row) => row.status === 'succeeded'))
})
