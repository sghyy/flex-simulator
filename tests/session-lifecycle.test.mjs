import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Flex } from '../src/flex/api/flex.ts'

const target = { positions: {} }
test('a pending timer advances without a foreground command, pauses and settles at its deadline', async () => {
  const f = new Flex()
  const { session } = await f.prepareRun(target)
  const ctx = session.start()
  const timer = await ctx.create_timer({ seconds: 1 })
  assert.ok(f.engine.backgroundPending)
  session.pause()
  f.engine.tick(500)
  assert.equal(f.engine.now, 0)
  session.resume()
  f.engine.tick(600)
  assert.equal(f.engine.now, 600)
  f.engine.tick(800)
  assert.equal(f.engine.now, 1000)
  assert.ok(!f.engine.backgroundPending)
  await ctx.wait_for_tasks([timer])
  await session.finish()
  assert.equal(f.engine.clock.tasks.length, 0)
})
test('successful virtual records replay in order with fresh timer IDs', async () => {
  const f = new Flex()
  const first = (await f.prepareRun(target)).session
  await first.run(async (c) => {
    const timer = await c.create_timer({ seconds: 1 })
    await c.set_rail_lights(false)
    await c.wait_for_tasks([timer])
  })
  const records = first.history
  assert.throws(() => records[2].command.taskIds.push('mutated'))
  const other = (await f.prepareRun(target)).session
  await other.replay(records)
  assert.equal(other.status, 'completed')
  assert.ok(other.history.every((h) => h.source === 'replay'))
  assert.notEqual(other.history[0].result, records[0].result)
  assert.deepEqual(other.history[2].command.taskIds, [other.history[0].result])
  assert.equal(f.engine.now, 2000)
  const bad = (await f.prepareRun(target)).session
  await assert.rejects(bad.replay(records.slice(1)), { name: 'UnboundTimer' })
  assert.equal(bad.status, 'failed')
  assert.equal(f.engine.reserved, false)
})
test('a stop from a finalization subscriber cannot release twice or change into success', async () => {
  const f = new Flex()
  const { session } = await f.prepareRun(target)
  session.subscribe(() => {
    if (session.status === 'finishing') session.stop()
  })
  await assert.rejects(
    session.run(async (c) => c.comment('preview')),
    { name: 'RunStopped' },
  )
  assert.equal(session.status, 'stopped')
  assert.ok(!f.engine.reserved)
})
test('a producer never starts when a synchronous start observer stops it', async () => {
  const f = new Flex()
  const { session } = await f.prepareRun(target)
  let entered = false
  session.subscribe(() => {
    if (session.status === 'running') session.stop()
  })
  await assert.rejects(
    session.run(() => {
      entered = true
    }),
    { name: 'RunStopped' },
  )
  assert.equal(entered, false)
  assert.equal(session.status, 'stopped')
  assert.ok(!f.engine.reserved)
})

test('a same-turn stop preserves a committed light change in the trace and cancels only queued input', async () => {
  const f = new Flex()
  const { session } = await f.prepareRun(target)
  const ctx = session.start()
  const first = ctx.set_rail_lights(false)
  const next = ctx.set_rail_lights(true)
  session.stop()
  await first
  await assert.rejects(next, { name: 'RunStopped' })
  assert.equal(f.engine.railLights, false)
  assert.equal(session.status, 'stopped')
  assert.deepEqual(
    session.history.map((x) => x.status),
    ['succeeded', 'cancelled'],
  )
})
test('the official legacy pause alias waits in the session, outside the mechanical engine', async () => {
  const f = new Flex()
  const { session } = await f.prepareRun(target)
  session.start()
  const waiting = session.execute({ commandType: 'pause', message: 'Hold preview' })
  assert.equal(session.status, 'waiting')
  assert.equal(session.prompt, 'Hold preview')
  assert.equal(session.history[0].command.commandType, 'waitForResume')
  assert.equal(f.engine.busy, false)
  session.resume()
  await waiting
  await session.finish()
})

test('task handles have live virtual timestamps and do not cross devices even when IDs match', async () => {
  const first = new Flex(),
    second = new Flex()
  const a = (await first.prepareRun(target)).session,
    b = (await second.prepareRun(target)).session
  const ca = a.start(),
    cb = b.start()
  const x = await ca.create_timer({ seconds: 2 })
  const y = await cb.create_timer({ seconds: 2 })
  assert.equal(x.id, y.id)
  assert.ok(x.started && !x.done)
  assert.equal(x.created_at.getTime(), 0)
  assert.equal(x.finished_at, null)
  await assert.rejects(ca.wait_for_tasks([y]), { name: 'InvalidTasks' })
  await ca.delay({ seconds: 1, msg: 'Preview' })
  assert.equal(first.engine.history.at(-1).params.message, 'Preview')
  await ca.wait_for_tasks([x])
  await a.finish()
  b.stop()
  assert.equal(x.finished_at.getTime(), 2000)
  assert.equal(x.done, true)
  assert.equal(y.done, false)
  assert.equal(y.cancelled, true)
  assert.equal(y.finished_at, null)
})
