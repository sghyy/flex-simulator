import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { screenMapper, screenReach } from '../src/world/screenReach.ts'
import { workPosition } from '../src/world/workPositions.ts'

const pixel = (x, y) =>
  new Vector3(0.462288 + (0.16248 * x) / 1024, 0.395795 - (0.10158 * y) / 600, 0.096837)
const middle = pixel(512, 300)
function cameraAt(width, height, eye = [0.192, 0.517, 1.32], target = new Vector3(0.232, 0.26, -0.13)) {
  const c = new PerspectiveCamera(32, width / height, 0.007, 18)
  c.position.fromArray(eye)
  c.lookAt(target)
  c.zoom = 0.64 * Math.min(1, c.aspect / 0.94)
  c.updateProjectionMatrix()
  c.updateMatrixWorld()
  return c
}

test('the operator approaches only as far as needed for the viewport, keeping the same lens', () => {
  for (const [width, height, eyeY, low, high, minHeight] of [
    [1280, 800, 0.347, 500, 535, 312],
    [1920, 1080, 0.347, 500, 535, 312],
    [390, 844, 0.347, 310, 340, 198],
    [844, 390, 0.347, 285, 320, 186],
    [1280, 800, 0.517, 436, 449, 251],
    [1920, 1080, 0.517, 540, 560, 310],
    [390, 844, 0.517, 225, 235, 130],
    [844, 390, 0.517, 210, 221, 121],
    [1280, 800, 0.797, 184, 199, 95],
    [390, 844, 0.797, 95, 103, 49],
  ]) {
    const c = cameraAt(width, height, [0.192, eyeY, 1.32])
    const original = c.position.clone()
    const lens = c.projectionMatrix.clone()
    const reach = () => screenReach(c, width, height, pixel)
    const plan = reach()
    assert.equal(plan.readable, false)
    assert.ok(c.position.equals(original))
    assert.ok(plan.eye.z >= 0.32)
    assert.equal(plan.eye.y, eyeY)
    c.position.copy(plan.eye)
    c.lookAt(plan.target)
    const arrived = reach()
    assert.ok(arrived.width >= low && arrived.width <= high)
    assert.ok(arrived.height >= minHeight)
    assert.ok(arrived.readable)
    assert.ok(arrived.eye.equals(c.position))
    c.position.z += 0.01
    assert.ok(reach().readable, 'a small movement must not repeatedly take control')
    assert.ok(lens.equals(c.projectionMatrix))
  }
})

test('a view offset or a previous tool camera must not impose its height on the operator', () => {
  for (const eyeY of [0.347, 0.517, 0.797]) {
    const c = cameraAt(780, 820, [0.26, 2.3, 1.7])
    c.setViewOffset(780, 820, 206, 0, 780, 820)
    const reach = () => screenReach(c, 780, 820, pixel, eyeY)
    const plan = reach()
    assert.equal(plan.eye.y, eyeY)
    assert.equal(c.position.y, 2.3)
    c.position.copy(plan.eye)
    c.lookAt(plan.target)
    assert.ok(reach().readable)
    for (const [u, v] of [[0, 0], [0, 600], [1024, 0], [1024, 600]]) {
      c.updateMatrixWorld()
      const x = (pixel(u, v).project(c).x + 1) * 390
      assert.ok(x > 4 && x < 780 - 412 - 4, 'a corner fell behind the settings panel')
    }
  }
})

test('returning from either USB bank stays readable across the full eye-height range', () => {
  // With the settings panel open, the narrow free area at 780 px is
  // particularly prone to clipping a corner after a small horizontal shift.
  for (let cm = 140; cm <= 185; cm++) {
    const eyeY = cm / 100 - 1.053
    for (const kind of ['usbLeft', 'usbRight']) {
      const { eye, target } = workPosition(kind, 780 / 820, eyeY)
      const camera = cameraAt(780, 820, eye.toArray(), target)
      camera.setViewOffset(780, 820, 206, 0, 780, 820)
      const reach = () => screenReach(camera, 780, 820, pixel, eyeY)
      const plan = reach()
      assert.equal(plan.eye.y, eyeY)
      camera.position.copy(plan.eye)
      camera.lookAt(plan.target)
      assert.ok(reach().readable)
      camera.position.z += 0.01
      assert.ok(reach().readable, kind + ' at ' + cm + ' cm')
    }
  }
})

test('readable oblique views stay put, and a clipped panel can require only a turn', () => {
  const c = cameraAt(1280, 800, [0.48, 0.37, 0.36], middle)
  const reach = () => screenReach(c, 1280, 800, pixel)
  const ready = reach()
  assert.ok(ready.readable)
  assert.ok(ready.eye.equals(c.position))
  c.lookAt(middle.clone().add(new Vector3(-0.18, 0, 0)))
  const turn = reach()
  assert.ok(!turn.readable)
  assert.ok(turn.eye.equals(c.position))
  c.lookAt(turn.target)
  assert.ok(reach().readable)
  c.position.z = -0.16
  c.lookAt(middle)
  assert.ok(!reach().readable, 'back face')
})

const device = new URL('../public/models/local/device.glb', import.meta.url)
test(
  'actual GLB display pixels project back to their UVs from both sides of the machine',
  { skip: existsSync(device) ? false : 'requires the local Flex model' },
  async () => {
    const loader = new GLTFLoader().register(() => ({ name: 'NO_TEXTURES', loadTexture: async () => null }))
    const { scene } = await loader.parseAsync(new Uint8Array(await readFile(device)).buffer, '')
    let glass
    scene.traverse((o) => {
      if (o.material?.name.includes('TOUCHSCREEN_DISPLAY_SLOT')) glass = o
    })
    assert.ok(glass)
    const screenPoint = screenMapper(glass)
    assert.ok(screenPoint(512, 300).distanceTo(middle) < 0.00001)
    const cameras = [0.45, 0.64].map((x) => cameraAt(1280, 800, [x, 0.36, 0.4], middle))
    for (const eyeY of [0.347, 0.517, 0.797]) {
      const c = cameraAt(1280, 800, [0.192, eyeY, 1.32])
      const { eye, target } = screenReach(c, 1280, 800, screenPoint)
      c.position.copy(eye)
      c.lookAt(target)
      c.updateMatrixWorld()
      assert.ok(screenReach(c, 1280, 800, screenPoint).readable)
      cameras.push(c)
    }
    for (const c of cameras) {
      const ray = new Raycaster()
      for (const [u, v] of [
        [36, 48],
        [512, 300],
        [926, 60],
        [740, 522],
        [985, 567],
      ]) {
        const point = screenPoint(u, v).project(c)
        ray.setFromCamera(point, c)
        const [hit] = ray.intersectObject(glass)
        assert.ok(hit && Math.hypot(hit.uv.x * 1024 - u, hit.uv.y * 600 - v) < 0.001)
      }
    }
  },
)
