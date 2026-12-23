import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { prewarmHardware } from '../src/flex/visual/prewarm.ts'
import { createGraphics } from '../src/graphics/controller.ts'

const view = { width: 3840, height: 2160, dpr: 1 }
const caps = {
  hdr: true,
  samples: [4],
  nativeSamples: 4,
  maxSize: 8192,
  maxAnisotropy: 16,
  limited: false,
}
test('installations suppress low-FPS suggestions and preserve manual graphics choices', () => {
  const changes = []
  const g = createGraphics('developer', caps, view, (value) => changes.push(value))
  const initial = g.getEffectiveSettings()
  assert.equal(initial.msaa, 4)
  assert.ok(initial.width * initial.height <= 4608000)
  for (let n = 0; n < 55; n++) assert.equal(g.sample(56), false)
  g.setInstalling(true)
  for (let n = 0; n < 200; n++) assert.equal(g.sample(56), false)
  g.setInstalling(false)
  for (let n = 0; n < 62; n++) assert.equal(g.sample(56), false)
  assert.equal(g.sample(56), true)
  assert.deepEqual(g.getEffectiveSettings(), initial)
  assert.equal(changes.length, 0)
  g.set('fxaa', false)
  assert.equal(g.getSettings().msaa, 4)
  assert.equal(g.getSettings().scale, 0)
  assert.equal(g.getSettings().ao, true)
  g.setInstalling(true)
  g.setPreset('low')
  assert.equal(g.getEffectiveSettings().msaa, 0)
  g.setPreset('balanced')
  assert.equal(g.getEffectiveSettings().msaa, 0)
  g.set('msaa', 4)
  assert.equal(g.getEffectiveSettings().msaa, 4)
  assert.equal(g.getSettings().preset, 'custom')
  const limited = createGraphics('developer', { ...caps, limited: true }, view, () => {})
  const modest = limited.getEffectiveSettings()
  assert.equal(modest.msaa, 4)
  assert.ok(modest.width * modest.height <= 2304000)
})

test('hardware warmup borrows GLB resources, creates only necessary fades and isolates failed loads', async (t) => {
  const warnings = t.mock.method(console, 'warn', () => {})
  const template = new T.Group()
  const parent = new T.Group().add(template)
  const geometry = new T.BoxGeometry()
  const paint = new T.MeshStandardMaterial()
  const mesh = new T.Mesh(geometry, paint)
  mesh.visible = false
  template.add(mesh)
  const calls = []
  const progress = []
  const batches = []
  const fades = new Set()
  const results = await prewarmHardware(
    ['head1000', 'head1000', 'bridge96', 'mod-cycler', 'bad', 'grip'],
    async (key) => {
      calls.push(key)
      if (key === 'bad') throw new Error('missing asset')
      return template
    },
    async (candidate) => {
      const paints = []
      candidate.traverse((o) => {
        if (!o.isMesh) return
        assert.equal(o.geometry, geometry)
        assert.equal(o.frustumCulled, false)
        paints.push(o.material)
      })
      batches.push(paints)
    },
    (done, total) => progress.push([done, total]),
    true,
    fades,
  )
  assert.deepEqual(calls, ['head1000', 'bridge96', 'mod-cycler', 'bad', 'grip'])
  assert.deepEqual(progress, [
    [0, 5],
    [2, 5],
    [4, 5],
    [5, 5],
  ])
  assert.equal(warnings.mock.callCount(), 1)
  assert.deepEqual(results.failed, ['bad'])
  assert.equal(results.loaded, 4)
  assert.equal(template.parent, parent)
  assert.equal(mesh.visible, false)
  assert.equal(mesh.material, paint)
  assert.equal(paint.transparent, false)
  assert.equal(fades.size, 1)
  const [fade] = fades
  assert.equal(fade.transparent, true)
  assert.deepEqual(batches, [[paint, paint], [paint, fade], [paint]])
})

test('a rejected GPU batch keeps unaffected siblings ready and allows another attempt', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const fades = new Set()
  let reject = true
  const run = (keys) =>
    prewarmHardware(
      keys,
      async (key) => {
        const geometry = new T.BoxGeometry()
        geometry.name = key
        return new T.Group().add(new T.Mesh(geometry, new T.MeshStandardMaterial()))
      },
      async (candidate) => {
        candidate.traverse((node) => {
          if (reject && node.geometry?.name === 'mod-bad') throw new Error('shader')
        })
      },
      () => {},
      false,
      fades,
    )
  const first = await run(['mod-good', 'mod-bad'])
  assert.deepEqual(first.failed, ['mod-bad'])
  assert.equal(first.loaded, 1)
  assert.equal(fades.size, 1)
  reject = false
  const second = await run(first.failed)
  assert.deepEqual(second.failed, [])
  assert.equal(second.loaded, 1)
  assert.equal(fades.size, 2)
})
