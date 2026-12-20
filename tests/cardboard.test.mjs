import assert from 'node:assert/strict'
import test from 'node:test'
import { Euler, Quaternion, Vector3, Vector4 } from 'three'
import { cardboardRig, stereoPosition, stereoPreview } from '../src/world/stereoPreview.ts'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`)

test('the phone viewer rotates around one head centre, including roll and a full turn', () => {
  const rig = cardboardRig()
  for (const [pitch, yaw, roll] of [[0,0,0],[0,90,0],[0,180,0],[60,-111,23],[0,0,90],[0,360,0]]) {
    const angles = [pitch, yaw, roll].map(n => n * Math.PI / 180)
    const q = new Quaternion().setFromEuler(new Euler(...angles, 'YXZ'))
    const [left, right] = rig.project(422 / 390, 3, q)
    near(left.position.clone().lerp(right.position, 0.5).distanceTo(stereoPosition), 0)
    near(right.position.clone().sub(left.position).applyQuaternion(q.clone().invert())
      .distanceTo(new Vector3(0.0639, 0, 0)), 0)
    for (const eye of [left, right]) {
      assert.equal(eye.layers.mask, 3)
      near(eye.getWorldDirection(new Vector3()).distanceTo(new Vector3(0, 0, -1).applyQuaternion(q)), 0)
      const point = new Vector3(0.22, 0.15, -1.4).applyMatrix4(eye.matrixWorld)
      near(point.clone().project(eye).unproject(eye).distanceTo(point), 0)
    }
  }
})

test('lens centres, projected rays and edges agree with the reference viewer profile', () => {
  const rig = cardboardRig()
  for (const aspect of [422 / 390, 0.8, 1.2]) {
    const eyes = rig.project(aspect, 3, new Quaternion())
    for (const [index, eye] of eyes.entries()) {
      const {panel, image} = rig.lenses[index]
      const axis = -panel.z / panel.x
      const side = index === 0 ? -1 : 1
      if (aspect === 422 / 390) {
        near(axis, 0.5 - side * 0.04568059967325)
        near(eye.fov, 100)
      }
      // Check the off-axis projection against independent physical rays, in mm.
      for (const [x, y] of [[0,0], [10,-15], [-21,9], [29,29]]) {
        const r = Math.hypot(x, y) / 39.3
        const factor = 1 + 0.33582564 * r ** 2 + 0.55348791 * r ** 4
        const optical = new Vector3(x * factor, y * factor, -39.3).add(eye.position).project(eye)
        near((optical.x + 1) / 2, image.z + x / 39.3 * factor * image.x)
        near((optical.y + 1) / 2, image.w + y / 39.3 * factor * image.y)
        if (x === 29) assert.ok(Math.abs(optical.x) > 1, 'the corner is outside the eye texture')
      }
    }
  }
})

test('tracked and fixed renders share the device frame and restore the caller viewport on failure', () => {
  const viewport = new Vector4(12, 23, 4, 5), scissor = viewport.clone()
  let clipping = true, target = 'original'
  const renderer = {
    getDrawingBufferSize: out => out.set(1689, 780), getPixelRatio: () => 2,
    getScissorTest: () => clipping, setScissorTest: on => { clipping = on },
    getRenderTarget: () => target, setRenderTarget: to => { target = to },
    getViewport: out => out.copy(viewport), getScissor: out => out.copy(scissor),
    setViewport: (...v) => v.length === 1 ? viewport.copy(v[0]) : viewport.set(...v),
    setScissor: (...v) => v.length === 1 ? scissor.copy(v[0]) : scissor.set(...v),
    clear() {},
  }
  const scene = {}, calls = []
  const draw = stereoPreview(renderer, { render(s, eye, redraw, focus, w, h, lens) {
    assert.equal(s, scene)
    assert.equal(clipping, true)
    assert.equal(target, null)
    assert.deepEqual([w,h], [844,780])
    calls.push([viewport.x, lens?.offset])
    if (calls.length === 4) throw Error('test failure')
  }})
  draw(scene, 3)
  assert.throws(() => draw(scene, 3, new Quaternion()), /test failure/)
  assert.deepEqual(calls.map(c => c[0]), [0,422.5,0,422.5])
  assert.deepEqual(calls.slice(0,2).map(c => c[1]), [undefined, undefined])
  near(calls[2][1], -0.03195)
  near(calls[3][1], 0.03195)
  assert.equal(target, 'original')
  assert.equal(clipping, true)
  assert.deepEqual(viewport.toArray(), [12,23,4,5])
  assert.deepEqual(scissor, viewport)
})
