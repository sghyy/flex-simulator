import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hw from '../src/flex/data/hardware.json' with { type: 'json' }
import { doorPoses } from '../src/flex/visual/door.ts'
import { fasteners } from '../src/flex/visual/toolMotion.ts'
import { operatorZoom } from '../src/world/camera.ts'
import { deckStation, workPosition } from '../src/world/workPositions.ts'

const point = (x, y, z) => new Vector3(x, y, z)
const sizes = [1280 / 800, 1.46, 4 / 3, 1, 0.94, 390 / 844]
const heights = [0.347, 0.517, 0.797] // 140, 157, 185 cm, floor Y = -1.053 m
const front = ['instrument', 'calibration', 'deckLeft', 'deckCenter', 'deckRight', 'stacker']

function observer(kind, aspect, eyeY) {
  const { eye, target } = workPosition(kind, aspect, eyeY)
  assert.equal(eye.y, eyeY)
  const camera = new PerspectiveCamera(32, aspect, 0.007, 18)
  camera.zoom = operatorZoom(aspect)
  camera.position.copy(eye)
  camera.lookAt(target)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld(true)
  return camera
}

function* observers(kind, aspects = sizes) {
  for (const eyeY of heights)
    for (const aspect of aspects) yield observer(kind, aspect, eyeY)
}

function inFrame(camera, p) {
  const { x, y, z } = p.clone().project(camera)
  assert.ok(
    Math.abs(x) < 0.96 && Math.abs(y) < 0.96 && Math.abs(z) < 1,
    'Outside framing margin at ' + camera.aspect + ' for ' + p.toArray() + ' projected ' + [x, y, z],
  )
}

const corners = ({ min, max }) =>
  Array.from({ length: 8 }, (_, i) =>
    point(i & 1 ? min.x : max.x, i & 2 ? min.y : max.y, i & 4 ? min.z : max.z),
  )

function unblocked(camera, p, model, tolerance = 0.001) {
  const to = p.clone().sub(camera.position)
  const ray = new Raycaster(camera.position, to.clone().normalize(), 0.007, to.length() - tolerance)
  const hit = ray
    .intersectObject(model, true)
    .find(({ object }) => object.visible && !/CLEAR|GLASS|VIEW_PC|FRONT_PMMA/.test(object.material.name))
  assert.ok(!hit, p.toArray() + ' hidden by ' + hit?.object.name)
}

test('stations are stable snapshots with one lab lens, including adjacent fixtures', () => {
  assert.equal(deckStation('C1', 'temperature'), 'deckLeft')
  assert.equal(deckStation('B2', 'magnetic'), 'deckCenter')
  assert.equal(deckStation('D3', 'chuteCovered'), 'deckRight')
  assert.equal(deckStation('C4', 'staging'), 'deckRight')
  assert.equal(deckStation('D3', 'stackerChute'), 'stacker')
  for (const kind of [...front, 'usbLeft', 'usbRight']) {
    for (const aspect of sizes) {
      const { eye, target } = workPosition(kind, aspect)
      assert.equal(eye.y, 0.517)
      if (front.includes(kind)) assert.ok(eye.z >= 0.4 && eye.z < 2.12)
      else assert.ok((eye.x < -0.25 || eye.x > 0.9) && eye.z >= -0.24)
      assert.ok(target.distanceTo(eye) > 0.4)
      eye.set(0, 0, 0)
      target.set(0, 0, 0)
      assert.equal(workPosition(kind, aspect).eye.y, 0.517)
      assert.ok(workPosition(kind, aspect).target.length() > 0)
    }
  }
})

const url = (name) => new URL('../public/models/local/' + name + '.glb', import.meta.url)
const local = { skip: existsSync(url('device')) ? false : '需要本地 Flex 资产' }
const loader = new GLTFLoader().register(() => ({ name: 'NO_TEXTURES', loadTexture: async () => null }))
async function load(part) {
  const bytes = await readFile(url(part))
  return (await loader.parseAsync(new Uint8Array(bytes).buffer, '')).scene
}
let robot
async function openFlex() {
  if (!robot) {
    robot = await load('device')
    doorPoses(robot)(true)
  }
  return robot
}

test(
  'open Flex keeps display, instrument insertion and both screw faces in the same view',
  local,
  async () => {
    const device = await openFlex()
    const lcd = device.getObjectByName('FLEX_TOUCHSCREEN_DISPLAY_SURFACE')
    const display = corners(new Box3().setFromObject(lcd, true))
    for (const kind of front) {
      for (const camera of observers(kind)) {
        for (const p of display) inFrame(camera, p)
      }
    }
    // Mount origins at the service end stops, in world metres (+Y up).
    const left = point(0, 0.50915, -0.11)
    const right = point(0.054, 0.50915, -0.11)
    const lowered = point(0, 0.4, -0.11)
    const extension = point(0.09805, 0.347325, -0.15775)
    const probe = device.getObjectByName('PROBE_CONTACT_PIN')
    const dock = new Box3().setFromObject(probe, true).getCenter(new Vector3())
    for (const [part, mounts, travel] of [
      ['single50', [left, right], point(0, 0, 0.202)],
      ['eight1000', [left, right], point(0, 0, 0.202)],
      ['head200', [lowered], point(0, 0, 0.237)],
      ['grip', [extension], point(0.16, 0, 0)],
    ]) {
      const model = await load(part)
      const bounds = corners(new Box3().setFromObject(model, true))
      for (const mount of mounts) {
        model.position.copy(mount)
        model.updateMatrixWorld(true)
        for (const camera of observers('instrument')) {
          inFrame(camera, dock)
          for (const p of bounds) {
            inFrame(camera, p.clone().add(mount))
            inFrame(camera, p.clone().add(mount).add(travel))
          }
          for (const socket of fasteners(part)) {
            const p = new Vector3(...socket).multiplyScalar(0.001).add(mount)
            inFrame(camera, p)
            unblocked(camera, p, device)
            // Ignore the socket recess and the captive screw head itself.
            unblocked(camera, p, model, 0.0035)
          }
        }
      }
    }
  },
)

test(
  'deck stations see both screw axes from the seat to the raised handle past the display',
  local,
  async () => {
    const device = await openFlex()
    for (const column of [1, 2, 3]) {
      const plate = await load('col' + column)
      for (const row of 'ABCD') {
        const slot = row + column
        const [x, y, z] = hw.mounts[slot]
        plate.position.copy(point(x, z, -y).multiplyScalar(0.001))
        plate.updateMatrixWorld(true)
        for (const side of ['LEFT', 'RIGHT']) {
          const screw = plate.getObjectByName('DECK_INSTALL_SCREW_' + side)
          const box = new Box3().setFromObject(screw, true)
          for (const camera of observers(deckStation(slot, ''), [1.6, 0.94])) {
            const p = box.getCenter(new Vector3())
            for (const height of [box.max.y, 0.2, 0.32]) {
              p.y = height
              inFrame(camera, p)
              unblocked(camera, p, device)
            }
          }
        }
      }
    }
  },
)

test('the calibration station sees the 96-channel probe shaft during the C2 edge taps', local, async () => {
  const device = await openFlex()
  const head = await load('head200')
  head.add(await load('ejector96'))
  // Reconstruct the primary nozzle and 44.5 mm probe projection in the
  // GLB's Y-up frame. The visible point sits 25 mm above the C2 contact.
  const localTip = point(-0.036, -0.30365, 0.0255)
  for (const [dx, dz] of [
    [0, 0],
    [0.008, 0],
    [-0.008, 0],
    [0, 0.008],
    [0, -0.008],
  ]) {
    const contact = point(0.228 + dx, -0.00025, -0.15 + dz)
    head.position.copy(contact).sub(localTip)
    head.updateMatrixWorld(true)
    const shaft = contact.add(point(0, 0.025, 0))
    for (const camera of observers('calibration')) {
      inFrame(camera, shaft)
      unblocked(camera, shaft, head)
      unblocked(camera, shaft, device)
    }
  }
})

test('tower remains in frame and A4 loading door clears all right USB selections', local, async () => {
  const device = await openFlex()
  const tower = await load('mod-tower')
  const [x, y] = hw.mounts.A3
  for (const row of [0, -y * 0.001]) {
    for (const [lift, slide] of [
      [0.012, 0.218],
      [0, 0],
    ]) {
      tower.position.set(x * 0.001 + slide, lift, row)
      tower.updateMatrixWorld(true)
      for (const camera of observers('stacker')) {
        for (const p of corners(new Box3().setFromObject(tower))) inFrame(camera, p)
      }
    }
  }
  for (const right of [false, true]) {
    for (const [eyeY, minPitch] of [[0.347, 17], [0.517, 13], [0.797, 8]]) {
      const camera = observer(right ? 'usbRight' : 'usbLeft', 1.6, eyeY)
      let previous
      for (let i = 0; i < 4; i++) {
        // USB pitch 15.4 mm. At 185 cm the vertical row subtends a
        // smaller angle, so the independent HUD picker remains essential.
        const p = point(right ? 0.664 : -0.1996, 0.0034 + 0.0154 * i, -0.562)
        inFrame(camera, p)
        unblocked(camera, p, device)
        if (right) unblocked(camera, p, tower)
        assert.ok(camera.position.distanceTo(p) < 1.05, 'beyond the port picker reach')
        const pixel = p.project(camera).y * 400
        if (i > 0) assert.ok(pixel - previous > minPitch)
        previous = pixel
      }
    }
  }
})
