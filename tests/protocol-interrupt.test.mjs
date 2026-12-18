import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Flex } from '../src/flex/api/flex.ts'
import { createProtocolRun } from '../src/flex/runtime/protocolRun.ts'
import { source } from './fixtures/protocol.mjs'
import { buildModule } from '../src/flex/visual/modules.ts'
import { createShakerOrbit } from '../src/flex/visual/shakerOrbit.ts'

const flush = () => new Promise((r) => setImmediate(r))
async function start() {
  const flex = new Flex()
  const { engine } = flex
  engine.setManualTime(true)
  const { read, act, tick } = createProtocolRun(flex, source)
  const send = type => act({ type })
  await send('analyze')
  await send('apply')
  await send('play')
  await flush()
  assert.equal(engine.command, 'waitForDuration')
  return { flex, engine, read, send, advance(ms) { engine.tick(ms); tick() } }
}

test('pause freezes the command clock; resume and double-stop do not submit a successor', async () => {
  const { flex, engine, read, send, advance } = await start()
  advance(1234)
  await send('pause')
  const before = read().elapsedMs
  assert.ok(before > 0)
  advance(10000)
  assert.equal(read().elapsedMs, before)
  await send('resume')
  advance(50)
  assert.ok(read().elapsedMs > before)
  await send('pause')
  await Promise.all([send('stop'), send('stop'), send('resume')])
  await flush()
  assert.equal(read().phase, 'stopped')
  assert.equal(read().history.length, 1)
  assert.equal(read().history[0].completed, 1)
  assert.equal(engine.reserved, false)
  assert.deepEqual(flex.runSession.history.map((r) => r.request.key), ['lamp', 'clock'])
})

test('stopping at the timer boundary never dispatches the prompt', async () => {
  const { flex, read, send, advance } = await start()
  advance(Infinity)
  await send('stop')
  await flush()
  assert.equal(read().phase, 'stopped')
  assert.equal(read().history.length, 1)
  assert.equal(flex.runSession.history.length, 2)
})

test('waiting for acknowledgement is cancellable without resuming', async () => {
  const { read, send, advance } = await start()
  advance(Infinity)
  await flush()
  assert.equal(read().phase, 'waiting')
  assert.equal(read().index, 2)
  await send('stop')
  await flush()
  assert.equal(read().phase, 'stopped')
  assert.equal(read().history[0].completed, 2)
})

test('independent GLB platform follows a frozen clock and settles at rest', async () => {
  const shaker = { id: 'platform', mount: 'C1', state: { shakeSpeedRpm: 600 } }
  const devices = { byId: (id) => id === shaker.id ? shaker : undefined, at: () => undefined }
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
  assert.equal(orbit.sample(devices, 0, false), true)
  orbit.sample(devices, 123, false)
  const frozen = platform.position.clone()
  assert.ok(frozen.distanceTo(rest) > 1e-6)
  orbit.sample(devices, 123, false)
  assert.deepEqual(platform.position, frozen)
  orbit.sample(devices, 142, false)
  assert.ok(frozen.distanceTo(platform.position) > 1e-6)
  shaker.state.shakeSpeedRpm = 0
  assert.equal(orbit.sample(devices, 160, false), false)
  assert.deepEqual(platform.position, rest)
})
