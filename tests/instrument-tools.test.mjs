import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createGantry } from '../src/flex/visual/gantry.ts'
import { carriageMotion, fasteners, plateMotion, toolMotion } from '../src/flex/visual/toolMotion.ts'

const parts = ['single50', 'single1000', 'eight50', 'eight1000', 'head200', 'head1000', 'grip', 'carriage']
const near = (a, b, tol = 1e-7) => assert.ok(Math.abs(a - b) < tol, a + ' != ' + b)
const at = (a, b) => near(a.distanceTo(b), 0)
const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1)
const along = (object, axis) => axis.clone().applyQuaternion(object.quaternion)
const origin = new Vector3()
const mm = (point) => new Vector3(...point).multiplyScalar(0.001)

// Measure the actual six flats half a millimetre inside the recess. ExtrudeGeometry
// bevels can shrink the aperture even if the nominal hex sizes are compatible.
function checkFit(cap, driver) {
  cap.updateWorldMatrix(true, true)
  const shaft = driver.children[0]
  const xyz = shaft.geometry.attributes.position
  const vertices = Array.from({ length: xyz.count }, (_, i) =>
    cap.worldToLocal(shaft.localToWorld(new Vector3().fromBufferAttribute(xyz, i))),
  )
  near(Math.min(...vertices.map((p) => p.z)), -1)
  const ray = new Raycaster()
  ray.layers.enableAll()
  ray.set(cap.localToWorld(origin.clone()), new Vector3(0, 0, -1).transformDirection(cap.matrixWorld))
  assert.ok(ray.intersectObject(cap, true)[0].distance > 0.001)
  for (let i = 0; i < 6; i++) {
    const angle = ((i + 0.5) * Math.PI) / 3
    const normal = new Vector3(Math.cos(angle), Math.sin(angle), 0)
    const extent = Math.max(...vertices.map((p) => p.dot(normal)))
    near(extent, 1.25)
    ray.set(cap.localToWorld(new Vector3(0, 0, -0.5)), normal.transformDirection(cap.matrixWorld))
    const hit = ray.intersectObject(cap, true)[0]
    assert.ok(hit)
    const clearance = hit.distance * 1000 - extent
    assert.ok(clearance > 0 && clearance < 0.1, 'hex clearance mm: ' + clearance)
  }
}

function preview(part, remove) {
  const body = new Group()
  const motion = toolMotion(body, part, remove)
  const tools = body.getObjectByName('Install.Tools')
  const caps = tools.children.filter((o) => o.name === 'Install.Captive')
  const driver = tools.getObjectByName('Install.HexDriver')
  return { body, motion, tools, caps, driver }
}

for (const part of parts)
  test(part + ' slides into place, drives each captive screw and reverses exactly', () => {
    const axis = part === 'grip' ? X : Z
    const sockets = fasteners(part).map(mm)
    const { body, motion, caps, driver } = preview(part, false)
    const back = preview(part, true)
    const count = part === 'carriage' ? 1 : part.startsWith('head') ? 4 : 2
    assert.equal(caps.length, count)
    assert.equal(sockets.length, count)
    assert.equal(new Set(sockets.map((p) => p.toArray().join(','))).size, count)
    assert.equal(back.motion.duration, motion.duration)
    motion.sample(0)
    if (part !== 'carriage') {
      assert.equal(body.visible, false)
      assert.ok(body.position.dot(axis) > 0.14)
    }
    let gap = body.position.dot(axis)
    const turns = caps.map(() => 0)
    const order = []
    const before = caps.map((c) => along(c, X))
    const depths = caps.map((c) => c.position.dot(axis))
    const strokes = Math.ceil(motion.duration / 17)
    let approached = false
    for (let frame = 0; frame <= strokes; frame++) {
      const t = (frame / strokes) * motion.duration
      motion.sample(t)
      back.motion.sample(motion.duration - t)
      const next = body.position.dot(axis)
      assert.ok(next >= 0 && next <= gap + 1e-9)
      if (next < gap && next > 0 && body.visible) approached = true
      gap = next
      at(body.position, axis.clone().multiplyScalar(gap))
      at(back.body.position, body.position)
      assert.equal(back.body.visible, body.visible)
      assert.equal(back.driver.visible, driver.visible)
      if (driver.visible) {
        near(gap, 0)
        at(back.driver.position, driver.position)
        at(along(back.driver, X), along(driver, X))
      }
      for (const [i, cap] of caps.entries()) {
        at(along(cap, Z), axis)
        const fromSocket = cap.position.clone().sub(sockets[i])
        at(fromSocket, axis.clone().multiplyScalar(fromSocket.dot(axis)))
        at(back.caps[i].position, cap.position)
        const tangent = along(cap, X)
        at(along(back.caps[i], X), tangent)
        const angle = Math.atan2(before[i].clone().cross(tangent).dot(axis), before[i].dot(tangent))
        before[i] = tangent
        if (Math.abs(angle) < 1e-9) continue
        assert.ok(angle < 0)
        assert.ok(driver.visible)
        at(along(driver, Y), axis)
        at(along(driver, X), tangent)
        at(driver.position, cap.position.clone().addScaledVector(axis, -0.001))
        if (order.at(-1) !== i) {
          order.push(i)
          checkFit(cap, driver)
        }
        turns[i] += angle
      }
    }
    assert.deepEqual(
      order,
      Array.from({ length: count }, (_, i) => i),
    )
    for (const [i, cap] of caps.entries()) {
      near(turns[i], -4 * Math.PI)
      assert.ok(depths[i] - cap.position.dot(axis) > 0.001)
    }
    if (part !== 'carriage') assert.ok(approached)
    at(body.position, origin)
    assert.ok(body.visible && !driver.visible)
    motion.dispose()
    back.motion.dispose()
  })

test('disposing one tool set releases its buffers and shared paints once, leaving the model and other tools live', () => {
  const first = preview('head1000', false)
  const other = preview('head1000', true)
  const part = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
  first.body.add(part)
  const events = new Map()
  function watch(root) {
    const owned = new Set()
    root.traverse((o) => {
      if (o.isMesh) owned.add(o.geometry).add(o.material)
    })
    for (const resource of owned) {
      events.set(resource, 0)
      resource.addEventListener('dispose', () => events.set(resource, events.get(resource) + 1))
    }
    return owned
  }
  const disposable = watch(first.tools)
  const retained = watch(other.tools)
  watch(part)
  first.motion.sample(first.motion.duration / 2)
  first.motion.dispose()
  assert.equal(first.tools.parent, null)
  assert.equal(part.parent, first.body)
  for (const [resource, eventsSeen] of events) assert.equal(eventsSeen, disposable.has(resource) ? 1 : 0)
  other.motion.dispose()
  for (const resource of retained) assert.equal(events.get(resource), 1)
  assert.equal(events.get(part.geometry), 0)
  assert.equal(events.get(part.material), 0)
})

test('release, align, fit and remove plate, then reconnect the right slide before homing it', () => {
  const root = new Group(),
    y = new Group(),
    x = new Group(),
    l = new Group(),
    r = new Group()
  root.add(y)
  y.add(x)
  x.add(l, r)
  const anchors = new Map()
  for (const [name, parent] of [
    ['left', l],
    ['right', r],
    ['extension', x],
  ]) {
    const point = new Group()
    parent.add(point)
    anchors.set(name, point)
  }
  const rig = createGantry({ root, anchors, installed: new Map() })
  const front = rig.motion('front96')
  front.sample(front.duration)
  const initial = rig.read()
  const unlock = carriageMotion(r, rig, false)
  unlock.sample(unlock.duration / 2)
  assert.ok(r.getObjectByName('Install.HexDriver').visible)
  unlock.sample(unlock.duration)
  assert.deepEqual(rig.read(), initial)
  unlock.dispose()
  assert.deepEqual(r.children, [anchors.get('right')])
  const plate = new Group()
  anchors.get('left').add(plate)
  const fit = plateMotion(plate, rig, false)
  const path = []
  for (let i = 0; i <= 100; i++) {
    fit.sample((i / 100) * fit.duration)
    const p = rig.read()
    if (i === 0) {
      assert.ok(!plate.visible)
      near(p.right, -195)
    } else {
      assert.ok(p.right <= path.at(-1).right)
      assert.ok(plate.position.z <= path.at(-1).z)
    }
    near(p.left, -210)
    if (plate.position.z < 0.12) near(p.right, p.left)
    path.push({ z: plate.position.z, visible: plate.visible, right: p.right })
  }
  assert.ok(path.some((p) => p.right > -210 && p.right < -195))
  assert.ok(path.some((p) => p.visible && p.z > 0.002 && p.z < 0.015))
  assert.ok(plate.visible)
  at(plate.position, origin)
  rig.setLinked(true)
  for (const action of ['plateReady', 'plateRelease']) {
    const move = rig.motion(action)
    move.sample(move.duration)
    near(r.position.y, l.position.y)
  }
  rig.setLinked(false)
  const remove = plateMotion(plate, rig, true)
  for (const [i, prior] of path.reverse().entries()) {
    remove.sample((i / 100) * remove.duration)
    near(rig.read().right, prior.right)
    near(plate.position.z, prior.z)
    assert.equal(plate.visible, prior.visible)
  }
  assert.deepEqual(rig.read(), initial)
  assert.equal(plate.visible, false)
  const lock = carriageMotion(r, rig, true)
  lock.sample(lock.duration / 2)
  assert.ok(r.getObjectByName('Install.HexDriver').visible)
  lock.sample(lock.duration)
  lock.dispose()
  assert.deepEqual(r.children, [anchors.get('right')])
  assert.deepEqual(rig.read(), initial)
  const homeRight = rig.motion('lockCarriage')
  homeRight.sample(homeRight.duration)
  assert.deepEqual(rig.read(), { ...initial, right: 0 })
})

const url = (part) =>
  new URL('../public/models/local/' + (part === 'carriage' ? 'rightLift' : part) + '.glb', import.meta.url)
test(
  'all 19 socket centres match full circular rims in the real instrument and lift GLBs',
  {
    skip: parts.every((part) => existsSync(url(part))) ? false : '需要本地仪器与右滑座模型',
  },
  async () => {
    const loader = new GLTFLoader().register(() => ({ name: 'NO_TEXTURES', loadTexture: async () => null }))
    let checked = 0
    for (const part of parts) {
      const data = await readFile(url(part))
      const { scene } = await loader.parseAsync(new Uint8Array(data).buffer, '')
      scene.updateMatrixWorld(true)
      // Measured radii in the source GLBs, separate from the temporary caps.
      const radius =
        part === 'carriage' ? 1.88 : part === 'grip' ? 1.92 : part.startsWith('head') ? 2.25 : 2.26
      const axis = part === 'grip' ? X : Z
      for (const point of fasteners(part)) {
        const centre = new Vector3(...point)
        const sectors = new Set()
        const v = new Vector3()
        scene.traverse((o) => {
          if (!o.isMesh) return
          const pos = o.geometry.attributes.position
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).multiplyScalar(1000).sub(centre)
            const axial = v.dot(axis)
            if (Math.abs(axial) > 0.12) continue
            if (Math.abs(v.addScaledVector(axis, -axial).length() - radius) > 0.015) continue
            const theta = Math.atan2(v.y, part === 'grip' ? v.z : v.x)
            sectors.add((Math.round((theta * 4) / Math.PI) + 8) % 8)
          }
        })
        assert.equal(sectors.size, 8, part + ' ' + point)
        checked++
      }
    }
    assert.equal(checked, 19)
  },
)
