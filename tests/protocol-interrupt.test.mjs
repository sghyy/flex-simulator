import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Flex } from '../src/flex/api/flex.ts'
import { createProtocolRun } from '../src/flex/runtime/protocolRun.ts'
import { defaults, analyzeDemo } from '../src/flex/runtime/protocolCatalog.ts'
import { buildModule } from '../src/flex/visual/modules.ts'
import { createShakerOrbit } from '../src/flex/visual/shakerOrbit.ts'

const preview = analyzeDemo({ ...defaults, reps: 1 })
const flush = () => new Promise((r) => setImmediate(r))
const held = (engine) => engine.devices.spatial.heldTips(engine.devices.at('left'))

async function start() {
  const flex = new Flex({})
  const { engine } = flex
  engine.setManualTime(true)
  const { read, act, tick } = createProtocolRun(flex)
  const send = (type) => act({ type })
  await act({ type: 'set', key: 'reps', value: 1 })
  await send('analyze')
  await send('apply')
  assert.equal(read().ready, true, read().message)
  assert.deepEqual(
    read().steps.map((s) => s.key),
    preview.steps.map((s) => s.key),
  )
  await send('play')
  await flush()
  const run = flex.runSession
  const current = () => run.history.at(-1)
  const advance = (delta) => {
    engine.tick(delta)
    tick()
  }
  // Do not synthesize a state snapshot. Drive the actual controller until
  // the requested physical presentation frame or on-device wait is active.
  const reach = async (predicate) => {
    for (let i = 0; i < preview.steps.length * 3; i++) {
      if (predicate()) return
      if (read().phase === 'waiting') await send('resume')
      else if (engine.busy) advance(Infinity)
      else if (!['running', 'stopping'].includes(read().phase)) break
      await flush()
    }
    assert.ok(
      predicate(),
      'unreachable frame: ' + JSON.stringify([read().phase, read().index, read().message]),
    )
  }
  const frame = (predicate) => {
    for (let i = 0; i < 1500 && engine.busy && !predicate(engine.progress); i++) advance(17)
    assert.ok(engine.busy && predicate(engine.progress), 'requested frame not observed')
  }
  const freeze = async () => {
    await send('pause')
    assert.equal(read().phase, 'paused')
    const frozen = structuredClone({
      now: engine.now,
      progress: engine.progress,
      elapsed: read().elapsedMs,
      index: read().index,
    })
    advance(60000)
    await flush()
    assert.deepEqual(
      { now: engine.now, progress: engine.progress, elapsed: read().elapsedMs, index: read().index },
      frozen,
    )
  }
  const stop = async () => {
    const count = run.history.length
    await Promise.all([send('stop'), send('stop'), send('resume')])
    await flush()
    if (read().phase === 'stopping' && engine.busy) advance(Infinity)
    await flush()
    const view = read()
    assert.equal(view.phase, 'stopped', view.message)
    assert.equal(run.history.length, count)
    assert.equal(view.history.length, 1)
    assert.equal(view.history[0].result, 'stopped')
    assert.equal(view.history[0].completed, run.history.filter((r) => r.status === 'succeeded').length)
    assert.equal(engine.blocked, false)
  }
  return { engine, run, read, send, current, advance, reach, frame, freeze, stop }
}

test('one-cycle controller resumes every visible transfer and reaches the same recorded end', async () => {
  const { engine, run, read, send, reach, frame, freeze, advance } = await start()
  for (const kind of ['carry', 'tip', 'discard', 'reader']) {
    await reach(() => engine.progress?.kind === kind)
    frame((p) =>
      kind === 'tip' ? p.attached : kind === 'discard' ? !p.attached && p.visible : p.hold === 'carried',
    )
    await freeze()
    await send('resume')
    assert.equal(read().phase, 'running')
    const before = engine.now
    advance(5)
    assert.ok(engine.now > before)
  }
  await reach(() => read().phase === 'waiting')
  const index = read().index
  advance(60000)
  assert.equal(read().index, index)
  await send('resume')
  await reach(() => read().phase === 'completed')
  assert.equal(run.status, 'completed')
  assert.deepEqual(
    run.history.map((r) => r.command.key),
    preview.steps.map((s) => s.key),
  )
  assert.ok(run.history.every((r) => r.status === 'succeeded'))
  assert.equal(read().history[0].completed, preview.steps.length)
  assert.equal(held(engine).length, 0)
  assert.equal(engine.devices.at('C2').labware.tips().length, 89)
  assert.equal(engine.devices.at('B3').labware.tips().length, 96)
  assert.ok(!engine.blocked)
})

for (const kind of ['carry', 'reader', 'tip', 'discard']) {
  test('controller stops a paused ' + kind + ' transfer at a committed ownership boundary', async () => {
    const { engine, read, send, current, reach, frame, freeze, stop, advance } = await start()
    await reach(() => engine.progress?.kind === kind)
    frame((p) =>
      kind === 'tip' ? p.attached : kind === 'discard' ? !p.attached && p.visible : p.hold === 'carried',
    )
    const { command } = current()
    await freeze()
    await stop()
    assert.equal(current().status, 'succeeded')
    if (kind === 'carry') assert.equal(engine.devices.at(command.destination).id, command.id)
    if (kind === 'reader')
      assert.equal(engine.devices.byId(command.id).state.is_lid_on, command.commandType.endsWith('/closeLid'))
    if (kind === 'tip' || kind === 'discard') {
      assert.equal(held(engine).length > 0, kind === 'tip')
      assert.equal(engine.hasMissingTips, kind === 'discard')
      assert.equal(read().hasTips, true)
      const clear = send('clearTips')
      // Resolve the mounted disposal fixture before advancing manual time.
      await flush()
      if (kind === 'tip') assert.equal(engine.command, 'dropTip')
      if (engine.busy) advance(Infinity)
      await clear
      assert.equal(read().hasTips, false)
      assert.equal(held(engine).length, 0)
      assert.equal(engine.hasMissingTips, false)
      await send('again')
      assert.equal(read().phase, 'idle')
    }
  })
}

test('stopping before transfer leaves the original plate in place', async () => {
  const { engine, current, reach, advance, stop } = await start()
  await reach(() => engine.progress?.kind === 'carry')
  advance(20)
  assert.equal(engine.progress.hold, 'source')
  const { id } = current().command
  const mount = engine.devices.byId(id).mount
  await stop()
  assert.equal(current().status, 'cancelled')
  assert.equal(engine.devices.at(mount).id, id)
})

test('active platform GLB freezes, resumes and returns to rest on cancellation', async () => {
  const { engine, send, reach, freeze, stop, advance } = await start()
  await reach(() => engine.devices.at('C1').state.shakeSpeedRpm > 0 && engine.command === 'waitForDuration')
  const shaker = engine.devices.at('C1')
  const bytes = await readFile(new URL('../public/models/local/mod-shaker.glb', import.meta.url))
  const loader = new GLTFLoader().register(() => ({
    name: 'GEOMETRY_ONLY',
    loadTexture: () => Promise.resolve(null),
  }))
  const { scene, animations } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
  scene.animations = animations
  const group = buildModule('shaker', 'C1', new Map([['mod-shaker', scene]]))
  group.name = 'shaker'
  const platform = group.getObjectByName('SHAKER_PLATFORM')
  const rest = platform.position.clone()
  const orbit = createShakerOrbit({ installed: new Map([[shaker.id, group]]) })
  const sample = () => orbit.sample(engine.devices, engine.now, false)
  assert.equal(sample(), true)
  advance(123)
  sample()
  const frozen = platform.position.clone()
  assert.ok(frozen.distanceTo(rest) > 1e-6)
  await freeze()
  sample()
  assert.deepEqual(platform.position, frozen)
  await send('resume')
  advance(19)
  sample()
  assert.ok(frozen.distanceTo(platform.position) > 1e-6)
  await stop()
  assert.equal(shaker.state.shakeSpeedRpm, 0)
  assert.equal(sample(), false)
  assert.deepEqual(platform.position, rest)
})

test('a transfer committed on the same tick as stop retains its identity and no successor is started', async () => {
  const { engine, reach, advance, current, stop } = await start()
  await reach(() => engine.progress?.kind === 'carry')
  const { id, destination } = current().command
  advance(Infinity)
  // Stop before the command promise resumes the run producer.
  assert.equal(current().status, 'running')
  await stop()
  assert.equal(current().status, 'succeeded')
  assert.equal(engine.devices.at(destination).id, id)
})

test('double stop and resume at the final frame cannot duplicate history or replay commands', async () => {
  const { run, read, send, advance, reach } = await start()
  await reach(() => read().index === preview.steps.length - 1)
  advance(Infinity)
  await Promise.all([send('stop'), send('stop'), send('resume')])
  await flush()
  assert.equal(read().history.length, 1)
  const record = read().history[0]
  assert.ok(['completed', 'stopped'].includes(record.result))
  assert.equal(read().phase, record.result)
  assert.equal(run.history.length, preview.steps.length)
  assert.equal(record.completed, preview.steps.length)
  assert.ok(run.history.every((r) => r.status === 'succeeded'))
})
