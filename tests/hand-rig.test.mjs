import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { handRig } from '../src/world/handRig.ts'

async function load(side) {
  const data = await readFile(new URL('../src/world/hands/' + side + '.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '')
  const mesh = scene.getObjectByProperty('isSkinnedMesh', true)
  const joint = (name) => mesh.skeleton.getBoneByName(name).getWorldPosition(new Vector3())
  const skin = () =>
    Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) =>
      mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld),
    )
  return { scene, mesh, joint, skin }
}

for (const side of ['left', 'right']) {
  test(
    side + ' hand preserves the bind lengths and closes the three free fingers towards the palm',
    async () => {
      const { scene, mesh, joint } = await load(side)
      const lengths = new Map()
      const links = new Map()
      for (const name of ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger']) {
        let parent = 'wrist'
        for (const part of [
          'metacarpal',
          'phalanx-proximal',
          'phalanx-intermediate',
          'phalanx-distal',
          'tip',
        ]) {
          if (name === 'thumb' && part === 'phalanx-intermediate') continue
          const child = name + '-' + part
          lengths.set(child, joint(child).distanceTo(joint(parent)))
          links.set(child, parent)
          parent = child
        }
      }
      const { root, pose, wrist, tip } = handRig(scene, side)
      assert.equal(mesh.skeleton.bones.length, 25)
      assert.ok(wrist.length() < 1e-7)
      assert.ok(tip.y < -0.04 && tip.z > -0.17, 'index should be relaxed initially')
      for (const value of [0, 0.25, 0.5, 0.75, 1]) {
        pose(value)
        assert.ok(joint('wrist').distanceTo(wrist) < 1e-7)
        for (const [child, parent] of links) {
          assert.equal(mesh.skeleton.getBoneByName(child).parent.name, parent)
          const distance = joint(child).distanceTo(joint(parent))
          assert.ok(Math.abs(distance - lengths.get(child)) < 1e-7, child)
        }
      }
      const sign = side === 'right' ? 1 : -1
      assert.ok(joint('thumb-tip').x * sign < tip.x * sign)
      assert.ok(tip.x * sign < -0.02)
      for (const finger of ['middle', 'ring', 'pinky']) {
        const folded = joint(finger + '-finger-tip')
        assert.ok(folded.y < -0.05 && folded.z > -0.105)
      }
      const direction = joint('index-finger-tip').sub(joint('index-finger-phalanx-proximal')).normalize()
      assert.ok(direction.distanceTo(new Vector3(0, 0, -1)) < 1e-6)
      const cuff = new Box3().setFromObject(root.getObjectByName('Nitrile cuff'))
      assert.ok(cuff.containsPoint(wrist) && Math.abs(cuff.max.z - 0.04) < 1e-6)
      assert.equal(root.getObjectByName('Coat sleeve'), undefined, 'the sleeve must move with the elbow')
    },
  )

  test(
    side + ' index skin contacts the glass without penetrating it and follows a moving wrist',
    async () => {
      const { scene, joint, skin } = await load(side)
      const { root, pose, tip } = handRig(scene, side)
      pose(1)
      const atContact = tip.clone()
      const points = skin()
      const vertex = points.findIndex((p) => p.distanceTo(tip) < 1e-7)
      assert.ok(vertex >= 0)
      assert.ok(
        points.every((p) => p.z >= tip.z - 1e-7),
        'skin crosses the contact plane',
      )
      assert.ok(tip.z < -0.18 && tip.z > -0.182)
      assert.ok(tip.z < joint('index-finger-tip').z - 0.009, 'joint centre is inside the glove')
      // The relaxed finger now curls farther, covering about 84 mm of arc.
      // Retain the sub-2.6 mm bound and check adjacent velocities too.
      const previous = tip.clone()
      let displacement
      for (let step = 40; step >= 0; step--) {
        root.position.set(0.2, 0.1, 0.005 * step)
        root.rotation.set(0.1, 0.01 * step, -0.1)
        pose(step / 40)
        assert.ok(root.localToWorld(tip.clone()).distanceTo(skin()[vertex]) < 1e-7)
        const delta = tip.clone().sub(previous)
        assert.ok(delta.length() < 0.0026, 'contact jumped during the gesture')
        if (displacement) assert.ok(delta.distanceTo(displacement) < 0.0001, 'contact jolted or reversed')
        if (step < 40) displacement = delta
        previous.copy(tip)
      }
      pose(1)
      assert.ok(tip.distanceTo(atContact) < 1e-7)
    },
  )
}
