import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve, relative, sep } from 'node:path'
import { createDevice } from '../src/app/device.ts'
import { change } from '../src/flex/runtime/assembly.ts'

const layout = () => change({}, {kind: 'set', slot: 'B1', part: 'cycler'})
const busy = { name: 'DeviceBusy' }
test('headless layers have no view, browser or Three.js imports, including transitive dependencies', () => {
  const root = resolve(import.meta.dirname, '../src')
  const seen = new Set()
  const check = file => {
    if (seen.has(file) || file.endsWith('.json')) return
    seen.add(file)
    const name = relative(root, file).split(sep).join('/')
    assert.doesNotMatch(name, /^(?:flex\/(?:visual|display)|ui|world|graphics)\//)
    const code = readFileSync(file, 'utf8')
      .replace(/^(?:import|export) type\s+(?:\{[^}]*\}|\w+)\s+from\s*['"][^'"]+['"]/gm, '')
    for (const [, path] of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      assert.ok(path.startsWith('.'), name + ' imports ' + path)
      check(resolve(dirname(file), /\.(ts|json)$/.test(path) ? path : path + '.ts'))
    }
  }
  check(resolve(root, 'app/device.ts'))
  for (const dir of ['sessions','runtime','motion','timeline']) {
    const path = resolve(root,'flex',dir)
    for (const file of readdirSync(path, { recursive: true })) if (file.endsWith('.ts')) check(resolve(path,file))
  }
  assert.ok(seen.has(resolve(root,'flex/motion/controls.ts')))
  assert.ok(seen.has(resolve(root,'flex/runtime/scene.ts')))
})

test('an existing instance survives switching projections and module control', async () => {
  const { scene, toggle } = createDevice(layout())
  const module = scene.devices.at('B1')
  const observe = () => {
    const frames = []
    scene.attach({sample(frame) { frames.push(frame) }, refresh() {}})
    return frames
  }
  const first = observe()
  const closing = toggle(module.id)
  scene.tick(120)
  await assert.rejects(toggle(module.id), busy)
  assert.equal(module.state.lid_position, 'open')
  scene.tick(Infinity)
  await closing
  assert.equal(module.state.lid_position, 'closed')
  const length = first.length
  const second = observe()
  const opening = toggle(module.id)
  scene.tick(Infinity)
  await opening
  assert.equal(first.length, length)
  assert.equal(second.at(-1).joint, 1)
  assert.equal(module.state.lid_position, 'open')
  assert.equal(scene.devices.at('B1'), module)
})

test('maintenance can publish its own edit once while external controls are locked', async () => {
  let locked = false
  const { scene, operator } = createDevice({}, () => locked)
  operator.begin()
  locked = true
  const owner = scene.session
  assert.equal(owner.kind, 'maintenance')
  await assert.rejects(scene.home(), busy)
  assert.throws(() => scene.acquire('playback'), busy)
  operator.door(true, done => { done(); done() })
  assert.equal(scene.motion.door, 1)
  const tx = operator.prepare(layout(), true)
  assert.throws(() => operator.prepare({}, true), busy)
  tx.commit()
  assert.throws(() => tx.commit(), { name:'StaleLayout' })
  tx.close()
  assert.deepEqual(scene.session, owner)
  assert.equal(scene.revision, 1)
  operator.home()
  operator.end()
  assert.equal(scene.session, undefined)
  assert.equal(scene.blocked, true)
  locked = false
  assert.equal(scene.blocked, false)
})

test('cancel and late callbacks cannot publish stale edits or revive expired ownership', async () => {
  const { scene, operator } = createDevice({})
  const cancelled = operator.prepare(layout(), false)
  await assert.rejects(scene.home(), busy)
  cancelled.close()
  assert.throws(() => cancelled.commit(), { name:'StaleLayout' })
  operator.begin()
  let late
  operator.door(true, done => { late = done })
  const pending = operator.prepare(layout(), true)
  operator.end()
  assert.throws(() => pending.commit(), { name:'ExpiredOwner' })
  pending.close()
  operator.begin()
  late()
  operator.end()
  assert.equal(scene.motion.door, 0)
  assert.equal(scene.revision, 0)
  assert.deepEqual(scene.assembly, {})
  const old = scene.acquire('playback')
  scene.release(old)
  const fresh = scene.acquire('playback')
  assert.throws(() => scene.release(old), {name:'ExpiredOwner'})
  assert.throws(() => operator.prepare(layout(), false), busy)
  await assert.rejects(scene.setLights(false), busy)
  scene.release(fresh)
})

test('maintenance path commits once, records the stable pose and rejects a previous wizard', () => {
  const { scene, operator } = createDevice({})
  operator.begin()
  const move = operator.plan('front', false)
  assert.notDeepEqual(scene.pose, move.path.end)
  move.commit()
  assert.deepEqual(scene.pose, move.path.end)
  assert.throws(() => move.commit(), {name:'StaleMotion'})
  const late = operator.plan('home', false)
  operator.end()
  operator.begin()
  assert.throws(() => late.commit(), {name:'ExpiredOwner'})
  operator.home()
  operator.end()
  assert.equal(scene.motion.x, 0)
})
