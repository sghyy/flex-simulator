import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { handRig } from '../src/world/handRig.ts'
import { gripOffset, heldPose } from '../src/world/handContact.ts'
import { hexDriver } from '../src/flex/visual/installProps.ts'

const names = ['thumb', 'index', 'middle', 'ring', 'pinky']

async function glove(side) {
  const file = await readFile(new URL('../src/world/hands/' + side + '.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '')
  const hand = handRig(scene, side)
  const mesh = scene.getObjectByProperty('isSkinnedMesh', true)
  const { skinIndex, skinWeight } = mesh.geometry.attributes
  const vertices = Array.from({ length: skinIndex.count }, (_, i) => {
    let best = 0
    for (let k = 1; k < 4; k++)
      if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k
    const bone = mesh.skeleton.bones[skinIndex.getComponent(i, best)]
    return { i, digit: names.indexOf(bone.name.split('-')[0]) }
  })
  const centre = (digit, joint) => hand.fingers[digit * 4 + joint].centre
  const p = new Vector3()
  function sample(fn) {
    for (const { i, digit } of vertices)
      fn(mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld).multiplyScalar(1000), digit)
  }
  return { ...hand, centre, sample }
}

for (const side of ['left', 'right']) {
  test(side + ' glove keeps fingers bent towards the palm and separated throughout grip cycles', async () => {
    const { pose, centre, fingers } = await glove(side)
    const a = new Vector3(), b = new Vector3()
    const previous = fingers.map(({ centre }) => centre.clone())
    for (const style of ['driver', 'bar', 'handle', 'drawer', 'support', 'pinch', 'plug']) {
      const peak = style === 'support' ? 0.61 : 0.95
      for (let step = 0; step <= 160; step++) {
        const amount = 1 - Math.abs(step - 80) / 80
        const contactPhase = step === 80 ? 'contact' : step < 80 ? 'approach' : 'release'
        pose(0, amount * peak, false, false, { style, contactPhase })
        for (const [i, f] of fingers.entries()) {
          assert.ok(f.centre.distanceTo(previous[i]) < 0.004, style + ' jumped at ' + step)
          previous[i].copy(f.centre)
        }
        for (let digit = 0; digit < 5; digit++) {
          for (let link = 1; link < 3; link++) {
            a.subVectors(centre(digit, link), centre(digit, link - 1)).normalize()
            b.subVectors(centre(digit, link + 1), centre(digit, link)).normalize()
            const limit = digit === 0 ? 76 : link === 1 ? 100 : 80
            assert.ok(MathUtils.radToDeg(a.angleTo(b)) < limit, style + ' joint overflexed')
            if (digit > 0) assert.ok(a.cross(b).x < 0, style + ' joint bent backwards')
          }
          // Ignore webbing at the finger roots. Include the segment midpoints,
          // since an opposing thumb can pass between adjacent joint samples.
          if (digit === 0) continue
          for (let x = 1; x <= 3; x += 0.5) {
            a.lerpVectors(centre(0, Math.floor(x)), centre(0, Math.ceil(x)), x % 1)
            for (let y = 1; y <= 3; y += 0.5) {
              b.lerpVectors(centre(digit, Math.floor(y)), centre(digit, Math.ceil(y)), y % 1)
              assert.ok(a.distanceTo(b) >= 0.013, style + ' crossed the thumb at ' + step)
            }
          }
        }
      }
    }
  })

  test(side + ' glove pinches the probe and opens wider for the connector without drifting at contact', async () => {
    const { pose, sample, fingers } = await glove(side)
    const anchor = gripOffset(true, side === 'right' ? 1 : -1).multiplyScalar(1000)
    for (const [style, radius] of [['pinch', 2], ['plug', 6.5]]) {
      pose(0, 0.95, true, false, { style, contactPhase: 'contact' })
      const distance = [Infinity, Infinity, Infinity]
      sample((p, digit) => {
        if (digit >= 0 && digit <= 2) distance[digit] = Math.min(distance[digit], p.distanceTo(anchor))
      })
      for (const gap of distance.slice(0, 2))
        assert.ok(Math.abs(gap - radius) < 0.9, style + ' gap in mm ' + gap)
      assert.ok(distance[2] > 14)
      const frozen = fingers.map(({ centre }) => centre.clone())
      for (const contactPhase of ['approach', 'contact', 'release']) {
        pose(0, 1, true, false, { style, contactPhase })
        fingers.forEach(({ centre }, i) => assert.ok(centre.distanceTo(frozen[i]) < 1e-7))
      }
    }
  })
}

test('the glove unwraps around the tapered driver before the mat takes its weight', async () => {
  const { pose, sample } = await glove('right')
  // Use the actual lathe profiles before the decorative grooves. These
  // slightly overestimate the envelope of the ribbed handle.
  const radius = new Float32Array(1801)
  for (const { geometry } of hexDriver().children) {
    if (geometry.type !== 'LatheGeometry') continue
    const points = geometry.parameters.points
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i]
      if (a.y === b.y) continue
      for (let k = Math.ceil(a.y * 10); k <= b.y * 10; k++)
        radius[k] = Math.max(radius[k], MathUtils.mapLinear(k / 10, a.y, b.y, a.x, b.x))
    }
  }

  for (let step = 0; step <= 168; step++) {
    const load = Math.min(1, step / 50, (168 - step) / 50)
    const padLift = Math.min(34, Math.abs(step - 84)) / 1000
    const contactPhase = load === 1 ? 'contact' : step < 84 ? 'approach' : 'release'
    pose(0, load, false, false, { style: 'pad', contactPhase, padLift, weight: 1 })
    const { point, rotation } = heldPose(new Vector3(), new Quaternion(), padLift)
    point.multiplyScalar(1000)
    rotation.invert()
    let thumb = Infinity, other = Infinity, low = Infinity, deepest = Infinity
    sample((p, digit) => {
      low = Math.min(low, p.y)
      p.sub(point).applyQuaternion(rotation)
      const gap = Math.hypot(p.x, p.z) - (radius[Math.round(p.y * 10)] ?? 0)
      deepest = Math.min(deepest, gap)
      if (digit === 0) thumb = Math.min(thumb, gap)
      if (digit > 0) other = Math.min(other, gap)
    })
    assert.ok(low > -80, 'glove crossed the mat at ' + step)
    assert.ok(deepest > -0.85, 'glove crossed handle at ' + step + ' by ' + -deepest + ' mm')
    if (load === 1) assert.ok(thumb < 2 && other < 2.2, 'unsupported driver at ' + step)
  }
})

test('the caddy is hooked by the middle pair, and the first contact depends on the task', async () => {
  const { pose, fingers } = await glove('right')
  const rest = fingers.map(({ joint }) => joint.quaternion.clone())
  const angle = i => fingers[i].joint.quaternion.angleTo(rest[i])
  pose(0, 0.07, false, false, { style: 'bar' })
  assert.ok(angle(8) > angle(10) && angle(10) < 1e-5, 'the middle knuckle must lead its tip')
  assert.ok(angle(8) > angle(4), 'the hook must start with the middle finger')
  pose(0, 0.07, true, false, { style: 'pinch' })
  assert.ok(angle(4) > angle(8), 'the index finger must lead the precision grip')
  pose(0, 1, false, true, { style: 'bar' })
  const fold = digit => angle(digit * 4) + angle(digit * 4 + 1) + angle(digit * 4 + 2)
  assert.ok(Math.min(fold(2), fold(3)) > Math.max(fold(1), fold(4)))
})
