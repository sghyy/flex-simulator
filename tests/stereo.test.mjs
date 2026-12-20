import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { fixedStereoRig, eyeWindow } from '../src/world/stereoPreview.ts'
import { interaction } from '../src/ui/interaction.ts'

test('both eyes share the Flex layers and convergence plane, with real depth disparity', () => {
  const rig = fixedStereoRig()
  for (const aspect of [0.77, 1.1, 0.8]) {
    const [left, right] = rig.project(aspect, 3)
    const l = new Vector3().setFromMatrixPosition(left.matrixWorld)
    const r = new Vector3().setFromMatrixPosition(right.matrixWorld)
    assert.ok(Math.abs(r.x - l.x - 0.064) < 1e-8)
    assert.equal(l.y, r.y)
    assert.equal(l.z, r.z)
    const middle = new Vector3(0.26, 0.245, -0.18)
    const front = middle.clone().lerp(l.clone().lerp(r, 0.5), 0.35)
    for (const eye of [left, right]) {
      assert.equal(eye.layers.mask, 3)
      const point = middle.clone().project(eye)
      assert.ok(Math.hypot(point.x, point.y) < 1e-6)
      assert.ok(point.unproject(eye).distanceTo(middle) < 1e-6)
    }
    const a = front.clone().project(left), b = front.clone().project(right)
    assert.ok(a.x > b.x)
    assert.ok(Math.abs(a.y - b.y) < 1e-6)
  }
})

test('stereo viewports use equal whole pixels and keep portrait views centred', () => {
  assert.deepEqual(eyeWindow(844, 390), { w: 422, h: 390, bottom: 0 })
  assert.deepEqual(eyeWindow(1441, 900), { w: 720, h: 900, bottom: 0 })
  const {w, h, bottom} = eyeWindow(391, 844)
  assert.equal(w, 195)
  assert.ok(bottom > 0 && Math.abs(844 - h - 2 * bottom) <= 1)
})

test('stereo owns observation only, including while a recording owns the device', () => {
  for (const environment of ['show','lab']) {
    const free = {environment, playback: {active: true, current: {}}}
    assert.equal(interaction(free).canPreview, true)
    const preview = interaction({...free, stereo: true})
    assert.equal(preview.activity, 'replay')
    assert.equal(preview.observation, 'stereo')
    for (const [name, value] of Object.entries(preview)) {
      if (name.startsWith('can')) assert.equal(value, false, name)
    }
    for (const state of [{captured:true}, {installation:{}}, {switching:true}, {selected:'left'},
      {playback: {controlsVisible:true}}, {playback: {loading:true}}, {settingsPage:'camera'}]) {
      assert.equal(interaction({...free, ...state}).canPreview, false)
    }
  }
})
