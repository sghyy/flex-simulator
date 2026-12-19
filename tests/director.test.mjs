import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { doorPoses } from '../src/flex/visual/door.ts'
import { replayDirector } from '../src/world/replayDirector.ts'
import { labelLayout } from '../src/world/replayLabel.ts'
import { viewController } from '../src/world/camera.ts'
import { replayPresentation } from '../src/flex/playback/observers.ts'
import { setLocale } from '../src/i18n.ts'

// Deliberately expose only the projection and the read-only presentation port.
function fixture(mode = 'show') {
  setLocale('zh-CN')
  globalThis.window = new EventTarget()
  globalThis.document = new EventTarget()
  const noop = () => {}
  const paint = { scale: noop, clearRect: noop, beginPath: noop, roundRect: noop, moveTo: noop,
    lineTo: noop, fill: noop, stroke: noop, arc: noop, fillText: noop,
    measureText: text => ({ width: text.length * 8 }) }
  document.createElement = () => ({ getContext: () => paint })
  const motion = { matches: false }
  globalThis.matchMedia = () => motion
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: document, style: {}, clientWidth: 1280, clientHeight: 800,
  })
  let frames = 0
  const invalidate = () => { frames++ }
  const camera = new PerspectiveCamera(32, 1.6, .007, 18)
  const view = viewController(camera, canvas, invalidate, () => false)
  view.enter(mode, 0, 0)
  const ids = { left: 'p1', right: 'p2', extension: 'gr' }
  const sample = {}
  const marks = []
  const action = { step: 12, label: '当前动作', en: 'Current action', subject: 'box', well: 'F1', actor: 'p2' }
  let phase = 'seat', diagnostics = true
  const clock = { time: 20, speed: 1, playing: false }
  const query = {
    getCurrentAction: () => action, getCurrentPhase: () => ({ kind: phase, label: '分段', en: 'Phase' }),
    eventsBetween: () => [], getHardwareId: key => ids[key], getHardwarePart: () => undefined,
    getDiagnostics: () => [{ step: 12, subject: 'box', severity: 'warning', detail: '有偏差', detailEn: 'Difference' }],
    getLiquid: (id, well, ms) => {
      assert.equal(id, 'box')
      assert.equal(well, 'F1')
      return { volume: ms, estimated: true }
    },
    spaceAt: ms => ({
      getInstance: id => ({ name: id, part: id, slot: 'B2' }),
      getAnchor(id, name) {
        if (sample.anchor) return sample.anchor
        if (id === 'gr' && name === 'jawCenter') return [200, 55, ms]
        if (id === 'p2' && name === 'A1') return [ms, 120, 70]
        if (id === 'p2' && name === 'H1') return [ms, 60, 70]
        if (id === 'p1' && name === 'A1') return [170, 120, 30]
      },
    }),
  }
  const { port, publish } = replayPresentation(() => ({
    clock, query, highlight: id => { marks.push(id); return !!id },
    locate: (id, well) => sample.subject ?? (id === 'box'
      ? { x: .16 + clock.time / 1000, y: well ? .05 : 0, z: -.245 } : undefined),
  }), invalidate, e => { throw e })
  const director = replayDirector({ view, camera, canvas, port, invalidate,
    changed: () => view.lock(director.active), diagnostics: () => diagnostics,
    name: id => id === 'box' ? 'Specimen' : id, toWorld: v => v.add(new Vector3(.01, 0, 0)) })
  let t = 0
  function run(n = 60) {
    for (let i = 0; i < n; i++) {
      t += 16
      view.animate(t)
      director.tick(t)
    }
  }
  const jump = (ms, next = phase) => {
    phase = next
    clock.time = ms
    publish('seek')
  }
  function overlay() {
    let drawn
    director.render({ render(scene, camera) { assert.ok(camera.isOrthographicCamera); drawn = scene } })
    return drawn
  }
  return { director, run, jump, publish, frames: () => frames, camera, overlay, motion, view, clock, ids,
    marks, action, sample, diagnostics: on => { diagnostics = on } }
}
function near(v, values) {
  const other = new Vector3(...values)
  assert.ok(v.distanceTo(other) < 1e-7, v.toArray() + ' vs ' + values)
}

for (const mode of ['lab', 'show']) {
  test(mode + ' preserves the same bookmark across shots, including entry from behind', () => {
    const { director: d, run, view, camera, frames, publish } = fixture(mode)
    const target = view.controls.target
    const initial = [-.54, mode === 'lab' ? view.eyeHeight : .53, -1.2]
    camera.position.set(...initial)
    const looking = [-.55, .2, -1.92]
    target.set(...looking)
    camera.lookAt(target)
    const zoom = camera.zoom
    d.choose('robot')
    run(12)
    assert.ok(d.active && !view.controls.enabled && camera.position.z < .8)
    d.choose('deck')
    run()
    near(target, [.239, .002, -.212])
    const settled = frames()
    run()
    assert.equal(frames(), settled)
    d.choose('free')
    run(4)
    assert.ok(d.active)
    run()
    near(camera.position, initial)
    near(target, looking)
    assert.equal(d.active, false)
    assert.equal(view.controls.enabled, mode === 'show')
    assert.equal(camera.zoom, zoom)
    d.choose('target')
    run(9)
    d.interrupt()
    assert.equal(d.mode, 'free')
    near(camera.position, initial)
    near(target, looking)
    d.choose('auto')
    run(42)
    publish('exit')
    near(camera.position, initial)
    near(target, looking)
    assert.equal(d.active, false)
    assert.equal(d.available('deck'), false)
    d.dispose()
  })
}

test('tools follow sampled anchors, with one coordinate transform and no mutable scene dependency', () => {
  const { director: d, view, run, jump, clock, motion, ids, frames } = fixture()
  const focus = view.controls.target
  d.choose('pipette')
  run()
  assert.equal(d.selected, 'p2')
  near(focus, [.03, .07, -.09])
  jump(132)
  run(1)
  assert.ok(focus.x > .03 && focus.x < .142)
  run()
  near(focus, [.142, .07, -.09])
  jump(20)
  run()
  near(focus, [.03, .07, -.09])
  assert.deepEqual(clock, { time: 20, speed: 1, playing: false })
  d.choose('gripper')
  motion.matches = true
  run(1)
  near(focus, [.21, .02, -.055])
  assert.equal(d.selected, 'gr')
  delete ids.extension
  jump(30)
  run()
  assert.ok(d.fallback && !d.available('gripper'))
  near(focus, [.239, .002, -.212])
  const idle = frames()
  run()
  assert.equal(frames(), idle)
  d.dispose()
})

test('auto tracks travel vs contact and falls back to the deck on missing targets', () => {
  const { director: d, view, run, jump, action, marks, publish } = fixture()
  d.choose('auto')
  d.setHighlight(true)
  jump(20, 'xy')
  run()
  assert.equal(d.selected, 'p2')
  jump(20, 'seat')
  run()
  near(view.controls.target, [.18, .05, -.245])
  assert.deepEqual(marks, ['p2', 'box'])
  delete action.actor
  delete action.subject
  jump(21)
  run()
  assert.ok(d.fallback)
  near(view.controls.target, [.239, .002, -.212])
  assert.deepEqual(marks, ['p2', 'box', undefined])
  publish('error')
  assert.equal(d.active, false)
  assert.equal(d.fallback, false)
  d.dispose()
})

test('tracking shots look through the front pane at the parked anchor and deck edges', async () => {
  const data = await readFile(new URL('../public/models/local/device.glb', import.meta.url))
  const loader = new GLTFLoader().register(() => ({ name: 'NO_TEXTURES', loadTexture: async () => null }))
  const device = (await loader.parseAsync(new Uint8Array(data).buffer, '')).scene
  doorPoses(device)(false)
  device.position.x = .01 // same nonzero world transform used by the fixture
  device.updateMatrixWorld(true)
  const ray = new Raycaster()
  const { director, run, view, camera, motion, sample, jump } = fixture('lab')
  motion.matches = true
  for (const mode of ['gripper', 'pipette', 'target', 'auto']) {
    director.choose(mode)
    for (const x of [20, 226, 433, 581.25]) for (const y of [41, 255, 406.725]) for (const z of [16, 166.025]) {
      sample.anchor = [x, y, z]
      sample.subject = new Vector3(x / 1000 + .01, z / 1000, -y / 1000)
      jump(0)
      run(1)
      near(view.controls.target, sample.subject.toArray())
      const to = sample.subject.clone().sub(camera.position)
      ray.far = to.length()
      ray.set(camera.position, to.normalize())
      const hit = ray.intersectObject(device, true)
        .find(({ object }) => !/CLEAR|GLASS|VIEW_PC|FRONT_PMMA/.test(object.material.name))
      assert.equal(hit?.object.name, undefined, mode + ' ' + sample.anchor + ' blocked by ' + hit?.object.name)
    }
  }
  director.dispose()
})

test('independent overlays are localized, distinguish estimates, suppress disabled diagnostics and release resources', () => {
  const { director: d, overlay, camera, view, run, jump, marks, frames, diagnostics, publish } = fixture()
  const eye = camera.position.clone()
  d.setInfo(true)
  run()
  assert.deepEqual(marks, [])
  assert.match(d.caption, /当前动作.*Specimen.*B2.*F1.*估算 20 µL.*有偏差/s)
  assert.equal(overlay().children.length, 3)
  near(camera.position, eye.toArray())
  const texture = overlay().children[2].material.map
  const revision = texture.version
  const before = frames()
  run()
  assert.equal(texture.version, revision)
  assert.equal(frames(), before)
  d.setHighlight(true)
  setLocale('en-US')
  jump(16)
  run()
  assert.deepEqual(marks, ['box'])
  assert.match(d.caption, /Current action.*Est. 16 µL.*Difference/s)
  diagnostics(false)
  run()
  assert.doesNotMatch(d.caption, /Difference/)
  d.setInfo(false)
  assert.equal(overlay(), undefined)
  assert.equal(d.caption, undefined)
  assert.deepEqual(marks, ['box'])
  d.setInfo(true)
  d.setHighlight(false)
  run()
  assert.deepEqual(marks, ['box', undefined])
  camera.lookAt(eye.clone().sub(view.controls.target).add(eye))
  run(1)
  assert.equal(d.caption, undefined)
  camera.lookAt(view.controls.target)
  run(1)
  assert.ok(d.caption)
  publish('exit')
  assert.equal(overlay(), undefined)
  assert.equal(d.info, false)
  assert.equal(d.highlight, false)
  let disposed = 0
  texture.addEventListener('dispose', () => disposed++)
  d.dispose()
  d.dispose()
  assert.equal(disposed, 1)
  publish('mount')
  run()
  assert.equal(overlay(), undefined)
})

test('readout stays inside the usable viewport across landscape, portrait and 4K', () => {
  for (const [w, h] of [[390, 844], [844, 390], [3840, 2160], [1280, 800]]) {
    for (const fx of [.02, .5, .98]) for (const fy of [.02, .5, .98]) {
      const box = labelLayout(w, h, w * fx, h * fy, 4)
      assert.ok(box.left >= 10 && box.left + box.w <= w - 9)
      assert.ok(box.upper >= Math.min(h * .18, 72) && box.upper + box.h <= h - Math.min(h * .31, 158) + .1)
    }
  }
})
