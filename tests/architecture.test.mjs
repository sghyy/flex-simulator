import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve, relative, sep } from 'node:path'
import { createDevice } from '../src/app/device.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { hardwareRequirements } from '../src/flex/runtime/runSetup.ts'

const layout = () => change({}, {kind: 'set', slot: 'B1', part: 'cycler'})
const busy = { name: 'DeviceBusy' }
const make = (initial = {}) => {
  const app = createDevice(initial)
  return { ...app, engine: app.flex.engine }
}

test('headless layers have no view, browser or Three.js imports, including transitive dependencies', () => {
  const root = resolve(import.meta.dirname, '../src')
  const seen = new Set()
  const check = file => {
    if (seen.has(file) || file.endsWith('.json')) return
    seen.add(file)
    const name = relative(root, file).split(sep).join('/')
    assert.doesNotMatch(name, /^(?:flex\/(?:visual|display)|ui|world|graphics)\//)
    const code = readFileSync(file, 'utf8')
    for (const [, path] of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      assert.ok(path.startsWith('.'), name + ' imports ' + path)
      check(resolve(dirname(file), /\.(ts|json)$/.test(path) ? path : path + '.ts'))
    }
  }
  check(resolve(root, 'app/device.ts'))
  for (const dir of ['api','engine','hardware','core','simulation','sessions','runner','state','runtime','motion']) {
    const path = resolve(root,'flex',dir)
    for (const file of readdirSync(path, { recursive: true })) if (file.endsWith('.ts')) check(resolve(path,file))
  }
  assert.ok(seen.size > 25)
})

test('the same device and history survive attaching, replacing and removing presentations', async () => {
  const { flex, engine, toggle } = make(layout())
  const module = flex.deck.B1.module
  const frame = { changed() {}, begin: step => ({duration: 1, sample() {}}) }
  engine.attachProjection(frame)
  const action = toggle(module.id)
  assert.throws(() => engine.attachProjection(), busy)
  engine.skip()
  await action
  const first = engine.history.at(-1)
  engine.attachProjection()
  await module.open_lid()
  await module.close_lid()
  const second = engine.history.at(-1)
  assert.deepEqual(first, second)
  assert.equal(flex.deck.B1.module, module)
  assert.equal(engine.motion.door, 0)
  const {session} = await flex.prepareRun(hardwareRequirements(flex.assembly))
  await session.run(async () => {
    await session.execute({ commandType: 'thermocycler/openLid', id: module.id })
    await session.execute({ commandType: 'thermocycler/closeLid', id: module.id })
  })
  // Unlike an immediate action, a queued command has a session-scoped key.
  assert.equal(session.history.at(-1).command.key, session.history.at(-1).id)
  assert.deepEqual({ ...first, key: session.history.at(-1).id }, engine.history.at(-1))
  assert.equal(engine.history.length, 5)
})

test('operator child commits bypass only their own UI lock and retain one owner', async () => {
  const { flex, engine, operator } = make()
  const {session} = await flex.prepareRun({positions: {}})
  operator.begin()
  engine.bindInputGuard(() => true)
  const owner = engine.session
  assert.equal(owner.kind, 'maintenance')
  assert.throws(() => session.start(), busy)
  await assert.rejects(engine.execute({commandType:'home'}), busy)
  await assert.rejects(engine.execute({commandType:'home'}, owner), {name: 'ExpiredOwner'})
  operator.door(true, done => {done(); done()})
  assert.equal(engine.motion.door, 1)
  assert.equal(engine.history.length, 1)
  const tx = operator.prepare(layout(), true)
  assert.throws(() => operator.prepare({}, true), busy)
  tx.commit()
  assert.throws(() => tx.commit(), {name:'StaleLayout'})
  tx.close()
  assert.deepEqual(engine.session, owner)
  operator.home()
  operator.end()
  assert.equal(engine.session, undefined)
  assert.throws(() => session.start(), {name:'StaleLayout'})
})

test('cancelled setup, late operator callbacks and recreated owners cannot publish stale edits', async () => {
  const { engine, operator } = make()
  const base = engine.snapshot()
  const cancelled = operator.prepare(layout(), false)
  await assert.rejects(engine.execute({commandType:'home'}), busy)
  cancelled.close()
  assert.throws(() => cancelled.commit(), { name:'StaleLayout' })
  operator.begin()
  let late
  operator.door(true, done => { late = done })
  const pending = operator.prepare(layout(), true)
  operator.end()
  assert.throws(() => pending.commit(), { name:'StaleLayout' })
  pending.close()
  operator.begin()
  late()
  operator.end()
  assert.deepEqual(engine.snapshot(), base)
  assert.equal(engine.history.length, 0)
  const old = engine.reserve('duplicate-id',engine.revision)
  engine.release(old)
  const fresh = engine.reserve('duplicate-id',engine.revision)
  assert.throws(() => engine.release(old), {name:'ExpiredOwner'})
  engine.release(fresh)
})

test('read-only snapshots detach task values and never grant write authority', async () => {
  const { engine } = make(layout())
  await engine.execute({commandType:'createTimer',durationMs:10})
  const snapshot = engine.snapshot()
  assert.throws(() => { snapshot.hardware[0].mount = 'A1' }, TypeError)
  assert.throws(() => { snapshot.motion.x = 1 }, TypeError)
  assert.equal(snapshot.tasks[0].status, 'running')
  engine.tick(10)
  assert.equal(snapshot.tasks[0].status, 'running')
  assert.equal(engine.snapshot().tasks[0].status, 'completed')
})

test('presentation failures are reported separately from the execution result', async () => {
  for (const phase of ['begin','sample','commit','changed']) {
    const {engine} = make()
    const errors = []
    const fail = where => { if (phase === where) throw Error(where) }
    engine.attachProjection({
      fault: e => errors.push(e.message),
      changed() {fail('changed')},
      begin() {
        fail('begin')
        return { duration: 10, sample() {fail('sample')}, commit() {fail('commit')} }
      },
    })
    const action = engine.execute({commandType:'simulator/openDoor'})
    engine.tick(1)
    assert.equal(engine.motion.door, 0)
    engine.skip()
    await action
    assert.ok(errors.includes(phase))
    assert.equal(engine.motion.door, 1)
    assert.equal(engine.history.at(-1).status,'succeeded')
    assert.equal(engine.busy,false)
  }
})

test('maintenance path commits once, records the stable pose and rejects a previous wizard', () => {
  const { engine, operator } = make()
  operator.begin()
  const move = operator.plan('front', false)
  assert.notDeepEqual(engine.pose, move.path.end)
  move.commit()
  assert.deepEqual(engine.pose, move.path.end)
  assert.throws(() => move.commit(), {name:'StaleMotion'})
  const late = operator.plan('home', false)
  operator.end()
  operator.begin()
  assert.throws(() => late.commit(), {name:'ExpiredOwner'})
  operator.home()
  operator.end()
  assert.deepEqual(engine.history.map(row => row.commandType), ['calibration/moveToMaintenancePosition', 'home'])
  assert.equal(engine.motion.x, 0)
})

test('snapshot distinguishes hardware and USB from a session binding without leaking live state', async () => {
  const { flex } = make()
  const { session } = await flex.prepareRun({ positions: { B1: 'cycler' }, usbPorts: { B1: 4 } }, 'simulate')
  const ready = flex.snapshot()
  const context = session.start()
  const item = context.load_module('thermocyclerModuleV2')
  const active = flex.snapshot()
  assert.equal(ready.run.status, 'ready')
  assert.equal(ready.run.bindings.length, 0)
  assert.equal(active.run.status, 'running')
  assert.equal(active.run.bindings[0].instanceId, item.id)
  assert.equal(active.hardware[0].usbPort, 4)
  assert.equal(active.hardware[0].parent, 'B1')
  assert.equal(active.assembly.B1.id, item.id)
  assert.throws(() => { active.assembly.B1.usbPort = 1 }, TypeError)
  await session.finish()
  assert.equal(flex.snapshot().run.status, 'completed')
  assert.equal(active.run.status, 'running')
})
