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
test('installations hold the effective quality but never override explicit choices', () => {
  const changes = []
  const g = createGraphics('developer', caps, view, (value) => changes.push(value))
  const sample = (count) => {
    for (let n = 0; n < count; n++) g.sample(56)
  }
  const { width, height, msaa } = g.getEffectiveSettings()
  assert.equal(msaa, 4)
  assert.ok(width * height <= 4608000)
  sample(29)
  g.setInstalling(true)
  sample(200)
  g.setInstalling(false)
  sample(29)
  assert.equal(changes.length, 0)
  g.setInstalling(false)
  sample(1)
  const [reduced] = changes
  assert.equal(reduced.preset, 'balanced')
  assert.deepEqual([reduced.width, reduced.height, reduced.msaa], [width, height, msaa])
  assert.equal(reduced.reflection, false)
  g.set('fxaa', false)
  assert.equal(g.getSettings().msaa, 4)
  assert.equal(g.getSettings().scale, 0)
  assert.equal(g.getSettings().ao, false)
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
  assert.equal(modest.msaa, 0)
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
