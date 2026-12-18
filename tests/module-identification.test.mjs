import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Engine } from '../src/flex/engine/engine.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { createModuleIdentification } from '../src/flex/visual/moduleIdentification.ts'

function setup(parts) {
  const devices = new Devices()
  for (const [slot, part] of Object.entries(parts))
    devices.reconcile(change(devices.assembly, { kind: 'set', slot, part }))
  const engine = new Engine(devices)
  const identify = (module, start, color) => engine.submit({
    commandType: 'identifyModule',
    params: { model: module.model, moduleId: module.id, start, ...(color !== undefined && { color }) },
  })
  return { devices, engine, identify }
}

async function load(part) {
  const bytes = await readFile(new URL('../public/models/local/mod-' + part + '.glb', import.meta.url))
  // Keep the original materials and metadata, skipping browser image decoding.
  const loader = new GLTFLoader().register(() => ({ name: 'NO_IMAGES', loadTexture: () => Promise.resolve(null) }))
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
  return scene
}

test('identification follows 10.1.0 color names, preserves request colors and only targets the assigned module', async () => {
  const { devices, engine, identify } = setup({ A3: 'stacker', B3: 'stackerMagnetic', D1: 'shaker' })
  const first = devices.at('A3'), other = devices.at('B3')
  const before = engine.snapshot()
  for (const [raw, color] of [
    [undefined, 'blue'], [null, 'blue'], ['', 'blue'], ['Blue', 'blue'], ['GR Een', 'white'],
    ['red', 'red'], ['GrEeN', 'green'], ['YELLOW', 'yellow'], ['white', 'white'],
  ]) {
    await identify(first, true, raw)
    assert.deepEqual(engine.identification(first), { color, startedAt: engine.now })
    assert.equal(engine.identification(other), undefined)
    const trace = engine.history.at(-1)
    assert.equal(trace.params.color, raw)
    assert.deepEqual(trace.result, {})
    assert.equal(trace.motion, undefined)
  }
  const snap = engine.snapshot()
  const captured = snap.hardware.find(d => d.id === first.id).identification
  assert.ok(Object.isFrozen(captured))
  assert.deepEqual(snap.motion, before.motion)
  assert.equal(snap.statusBarRevision, before.statusBarRevision)
  assert.equal(snap.railLights, before.railLights)
  const invalid = { commandType: 'identifyModule', id: first.id, model: first.model, start: true }
  for (const [overrides, name] of [
    [{ start: 1 }, 'InvalidCommand'], [{ color: false }, 'InvalidCommand'],
    [{ id: 'missing' }, 'ModuleNotLoadedError'], [{ model: 'vacuumModuleV1' }, 'WrongModuleTypeError'],
    [{ id: devices.at('D1').id, model: devices.at('D1').model }, 'UnsupportedCommand'],
  ]) await assert.rejects(engine.execute({ ...invalid, ...overrides }), { name })
  assert.deepEqual(engine.snapshot(), snap)
  await identify(first, false)
  assert.equal(engine.identification(first), undefined)
  assert.equal(captured.color, 'white')
  assert.equal(engine.continuousPending, false)
})

test('two GLB towers pulse independently, pause, restore shared materials and detach without stale LEDs', async () => {
  const source = await load('tower')
  const { devices, engine, identify } = setup({ A3: 'stacker', B3: 'stackerMagnetic' })
  const first = devices.at('A3'), other = devices.at('B3')
  const installed = new Map([[first.id, source.clone()], [other.id, source.clone()]])
  const sample = createModuleIdentification({ installed })
  const lens = d => installed.get(d.id).getObjectByName('STATUS_LIGHT_MESH')
  const idle = lens(first).material
  assert.equal(idle, lens(other).material)
  assert.equal(idle.userData.flexVisualLamp.kind, 'stacker')
  await identify(first, true)
  sample(engine, false)
  assert.equal(engine.continuousPending, true)
  assert.notEqual(lens(first).material, idle)
  assert.equal(lens(other).material, idle)
  assert.equal(lens(first).material.emissive.getHexString(), idle.userData.flexVisualLamp.states.attention[0].slice(1))
  assert.equal(lens(first).material.emissiveIntensity, 0.5)
  engine.tick(500)
  sample(engine, false)
  const dim = lens(first).material.emissiveIntensity
  assert.ok(dim < 0.5)
  engine.pause()
  engine.tick(400)
  sample(engine, false)
  assert.equal(lens(first).material.emissiveIntensity, dim)
  engine.resume()
  await identify(other, true, 'yellow')
  sample(engine, true)
  assert.equal(lens(first).material.emissiveIntensity, 0.5)
  assert.equal(lens(other).material.emissive.getHexString(), 'ffff00')
  const previous = lens(first)
  installed.set(first.id, source.clone())
  sample(engine, true)
  assert.equal(previous.material, idle)
  assert.notEqual(lens(first).material, idle)
  await identify(other, false)
  sample(engine, false)
  assert.equal(lens(other).material, idle)
  engine.reconcile(change(devices.assembly, { kind: 'set', slot: 'A3', part: null }))
  sample(engine, false)
  assert.equal(lens(first).material, idle)
  assert.equal(engine.identification(first), undefined)
  assert.equal(engine.continuousPending, false)
})

test('vacuum manifold retains the logical indication without guessing an emitter or requesting continuous redraw', async () => {
  const group = await load('vacuum')
  const { devices, engine, identify } = setup({ A3: 'vacuumShort' })
  const vacuum = devices.at('A3')
  const sample = createModuleIdentification({ installed: new Map([[vacuum.id, group]]) })
  const materials = new Map()
  group.traverse(node => { if (node.isMesh) materials.set(node, node.material) })
  assert.ok(materials.size > 0)
  await identify(vacuum, true, 'red')
  sample(engine, false)
  assert.equal(engine.identification(vacuum).color, 'red')
  assert.equal(engine.continuousPending, false)
  for (const [node, source] of materials) assert.equal(node.material, source)
  await identify(vacuum, false)
  assert.equal(engine.identification(vacuum), undefined)
})
