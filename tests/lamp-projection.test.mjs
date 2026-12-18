import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createLampProjection } from '../src/flex/visual/lampProjection.ts'

async function materials(name) {
  const loader = new GLTFLoader().register(() => ({
    name: 'NO_TEXTURES',
    loadTexture: () => Promise.resolve(null),
  }))
  const file = new URL('../public/models/local/' + name + '.glb', import.meta.url)
  const { scene } = await loader.parseAsync(new Uint8Array(await readFile(file)).buffer, '')
  const found = []
  scene.traverse(o => { if (o.isMesh) found.push(o.material) })
  return found
}

test('real GLB lamp channels preserve early preferences and isolate cabin, strip, diffuser and hub', async () => {
  const [device, hub] = await Promise.all(['device', 'mod-hub'].map(materials))
  const cabin = device.filter(m => m.name === 'R128_CABIN_WHITE_EMITTER')
  const strip = device.find(m => m.name === 'R128_STATUS_LUMINOUS_CORE')
  const cover = device.find(m => m.name === 'R128_STATUS_OPAL_COVER')
  const external = hub.find(m => m.name === 'R128_STATUS_LUMINOUS_CORE_HUB')
  const untouched = [cover, external]
  const snapshot = () => untouched.map(m => [m.color.getHex(), m.emissive.getHex(), m.emissiveIntensity])
  const before = snapshot()
  let repaints = 0
  const lamps = createLampProjection(() => repaints++)
  lamps.setStatusLights(false)
  lamps.sync(false)
  for (const m of [...device, ...hub]) lamps.bind(m)
  assert.equal(cabin.length, 2)
  assert.ok(cabin.every(m => !m.emissiveIntensity))
  assert.equal(strip.emissiveIntensity, 0)
  lamps.sync(true, 'running')
  assert.ok(cabin.every(m => m.emissiveIntensity > 0))
  assert.equal(strip.emissiveIntensity, 0)
  lamps.setStatusLights(true)
  assert.ok(strip.emissiveIntensity > 0)
  assert.equal(strip.emissive.getHexString(), '23f153')
  lamps.sync(false, 'paused')
  assert.ok(cabin.every(m => !m.emissiveIntensity))
  assert.equal(strip.emissive.getHexString(), '357bff')
  const atPause = repaints
  lamps.sync(false, 'waiting')
  lamps.setStatusLights(true)
  assert.equal(repaints, atPause)
  lamps.sync(false, 'stopped')
  assert.equal(strip.emissive.getHexString(), 'f1f5f5')
  assert.deepEqual(snapshot(), before)
})
