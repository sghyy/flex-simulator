import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Group, Vector3, Quaternion, Raycaster } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { handRig } from '../src/world/handRig.ts'
import { operatorCoat } from '../src/world/operatorCoat.ts'

async function glove(side) {
  const data = await readFile(new URL('../src/world/hands/' + side + '.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '')
  return handRig(scene, side)
}

const up = new Vector3(0, 1, 0),
  zAxis = new Vector3(0, 0, 1)
const chest = new Vector3(0.32, 0.35, 1.18)
function pose(scale, yaw, flex) {
  const turn = new Quaternion().setFromAxisAngle(up, yaw)
  return [-1, 1].map((side) => {
    const shoulder = new Vector3(0.18 * side, 0, 0).multiplyScalar(scale).applyQuaternion(turn).add(chest)
    const elbow = new Vector3(0.14 * side, -1, 0.07)
      .setLength(0.3 * scale)
      .applyQuaternion(turn)
      .add(shoulder)
    const wrist = new Vector3(-0.11 * side, -Math.cos(flex), -Math.sin(flex))
      .setLength(0.26 * scale)
      .applyQuaternion(turn)
      .add(elbow)
    const rotation = new Quaternion().setFromUnitVectors(zAxis, elbow.clone().sub(wrist).normalize())
    rotation.multiply(new Quaternion().setFromAxisAngle(zAxis, 0.37 * side))
    return { shoulder, elbow, wrist, rotation }
  })
}
const close = (a, b, epsilon = 1e-6) =>
  assert.ok(a.distanceTo(b) < epsilon, [a.toArray(), b.toArray()].join(' vs '))

test('the chest drives both arm chains and the 25 hand bones retain their wrist space at all body sizes', async () => {
  const gloves = await Promise.all([glove('left'), glove('right')])
  const coat = operatorCoat(...gloves.map((g) => g.root))
  const { root } = coat
  for (const scale of [0.94, 1, 1.1]) {
    for (const yaw of [-Math.PI / 2, 0.8, Math.PI]) {
      for (const flex of [0, 0.2, 1.5, 2.5]) {
        const arms = pose(scale, yaw, flex)
        coat.pose(chest, yaw, scale, arms)
        for (const [i, arm] of arms.entries()) {
          const name = i ? 'Right' : 'Left'
          const sleeve = root.getObjectByName(name + ' sleeve')
          const hand = gloves[i]
          const skin = hand.root.getObjectByProperty('isSkinnedMesh', true)
          const wrist = root.getObjectByName(name + ' wrist')
          const elbow = wrist.parent
          const shoulder = elbow.parent
          assert.ok(sleeve.isSkinnedMesh && !sleeve.frustumCulled)
          assert.equal(shoulder.parent.parent.name, 'Chest')
          assert.equal(skin.skeleton.bones.length, 25)
          assert.equal(hand.root.parent, wrist)
          close(shoulder.getWorldPosition(new Vector3()), arm.shoulder)
          close(elbow.getWorldPosition(new Vector3()), arm.elbow)
          close(wrist.getWorldPosition(new Vector3()), arm.wrist)
          close(skin.skeleton.getBoneByName('wrist').getWorldPosition(new Vector3()), arm.wrist)
          close(hand.root.getWorldScale(new Vector3()), new Vector3(1, 1, 1))
          assert.ok(hand.root.getWorldQuaternion(new Quaternion()).angleTo(arm.rotation) < 1e-6)
          hand.pose(1)
          assert.ok(hand.tip.z < -0.18 && hand.tip.z > -0.182)
          const tip = hand.root.localToWorld(hand.tip.clone())
          close(tip, hand.tip.clone().applyQuaternion(arm.rotation).add(arm.wrist))
        }
      }
    }
  }
})

test('sleeve skin follows a bent elbow, remaining gathered inside the unscaled glove bead', () => {
  const coat = operatorCoat(new Group(), new Group())
  const sleeve = coat.root.getObjectByName('Right sleeve')
  const g = sleeve.geometry
  const z = g.attributes.position.getZ(0)
  const count = Array.from({ length: g.attributes.position.count }, (_, i) => i).filter(
    (i) => g.attributes.position.getZ(i) === z,
  ).length
  for (const scale of [0.94, 1, 1.1]) {
    const arms = pose(scale, 0.3, 2.25)
    coat.pose(chest, 0.3, scale, arms)
    const { rotation, wrist, elbow } = arms[1]
    const undo = rotation.clone().invert()
    let hingeCount = 0
    const point = new Vector3()
    for (let i = 0; i < g.attributes.position.count; i++) {
      sleeve.getVertexPosition(i, point)
      assert.ok(Number.isFinite(point.length()))
      if (i < count) {
        point.sub(wrist).applyQuaternion(undo)
        assert.ok(Math.abs(point.z - 0.031) < 1e-6)
        assert.ok(Math.hypot(point.x / 0.0324, point.y / 0.0257) < 1)
      } else if (g.attributes.skinIndex.getX(i) === 1 && g.attributes.skinWeight.getY(i) === 1) {
        const radius = point.distanceTo(elbow) / scale
        assert.ok(radius > 0.046 && radius < 0.065, 'the elbow fold collapsed')
        hingeCount++
      }
    }
    assert.equal(hingeCount, count)
  }
})

test('the coat uses one cloth draw per sleeve and one for the front and leaves the level gaze clear', () => {
  const coat = operatorCoat(new Group(), new Group())
  const { root } = coat
  coat.pose(chest, 0, 1, pose(1, 0, 0.22))
  const cloth = []
  root.traverse((node) => {
    if (node.isMesh) cloth.push(node)
  })
  assert.equal(cloth.length, 3)
  assert.equal(new Set(cloth.map((m) => m.material)).size, 1)
  const camera = chest.clone().add(new Vector3(0, 0.17, -0.16))
  const ray = new Raycaster(camera, new Vector3(0, 0, -1))
  assert.equal(ray.intersectObject(root).length, 0)
  ray.ray.direction.set(0, -1, 0.17).normalize()
  assert.equal(ray.intersectObject(root)[0]?.object.name, 'Lab coat')
})
