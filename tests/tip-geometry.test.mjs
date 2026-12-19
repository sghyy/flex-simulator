import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3, Group, InstancedMesh, Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hardware from '../src/flex/data/hardware.ts'

import { home } from '../src/flex/motion/gantry.ts'
import { createMotionView } from '../src/flex/playback/motionView.ts'
import { toolGeometry, displayTips, updateVacancies } from '../src/flex/playback/motionTips.ts'

// Independent contract-1 visual fixtures. Measure GLB shells and the lowest
// metal vertex. Do not derive the expectation from the animation or its pose.
const variants = [
  ['single50', 1, [20, 50]],
  ['single1000', 1, [50, 200, 1000]],
  ['eight50', 8, [20, 50]],
  ['eight1000', 8, [50, 200, 1000]],
  ['head200', 96, [20, 50, 200]],
  ['head1000', 96, [50, 200, 1000]],
]
const mm = ([x, y, z]) => new Vector3(x, z, -y).multiplyScalar(0.001)
const models = new Map()
const loader = new GLTFLoader().register(() => ({
  name: 'GEOMETRY_ONLY',
  loadTexture: () => Promise.resolve(null),
}))
async function model(name) {
  if (!models.has(name)) {
    const bytes = await readFile(new URL('../public/models/local/' + name + '.glb', import.meta.url))
    const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
    scene.name = name
    models.set(name, scene)
  }
  return models.get(name).clone()
}

async function fixture(part, count, rackName) {
  const mount = count === 8 ? 'right' : 'left'
  const tool = { id: 'tool', part }
  const rack = { id: 'rack', instance: 'rack', part: rackName }
  const layout = {
    assembly: { [mount]: tool }, wares: new Map([[rack.id, rack]]), modules: new Map(),
  }
  const root = new Group()
  root.position.set(1.04, 0.82, 0.73)
  const child = (parent, xyz) => {
    const g = new Group()
    parent.add(g)
    if (xyz) g.position.copy(mm(xyz))
    return g
  }
  const y = child(root, hardware.mounts.gantry),
    x = child(y, hardware.mounts.carriage)
  const anchors = new Map(
    ['left', 'right', 'extension'].map((name) => [
      name,
      child(name === 'extension' ? x : child(x), hardware.mounts[name]),
    ]),
  )
  const mounted = child(anchors.get(mount)),
    source = child(root)
  mounted.name = part
  const metal = await model(part),
    ejector = await model('ejector' + count)
  mounted.add(metal, ejector)
  const original = await model('tip-' + rackName)
  original.updateMatrixWorld(true)
  const batches = []
  original.traverse((o) => {
    if (!o.isMesh) return
    const b = new InstancedMesh(o.geometry, o.material, 96)
    b.name = 'tips.' + rackName
    hardware.seatsMm.forEach((v, i) =>
      b.setMatrixAt(i, new Matrix4().makeTranslation(mm(v)).multiply(o.matrixWorld)),
    )
    source.add(b)
    batches.push(b)
  })
  root.updateMatrixWorld(true)
  const machine = {
    root,
    anchors,
    installed: new Map([
      [tool.id, mounted],
      [rack.id, source],
    ]),
  }
  const nozzles = toolGeometry(layout, mount)
  const {group} = displayTips(rack, mount, nozzles, count === 1 ? 'H12' : 'A1')
  const indexes = group.matches.map(({index}) => index)
  const idle = {
    pose: home, readers: new Map(), objects: new Map([[rack.id, {position: [0, 0, 0]}]]),
    tips: {}, missing: new Map(), ejector: {},
  }
  const held = {
    ...idle, tips: {[mount]: group}, ejector: {[mount]: nozzles.rise},
    missing: updateVacancies(idle.missing, rack.id, indexes, true),
  }
  const view = createMotionView(machine, layout, { sample: time => time === 1 ? held : idle })
  return { machine, metal, mounted, ejector, batches, indexes, view }
}

// All per-frame measurements below are in the current three-dimensional
// scene. Three.js is Y-up in metres. Imported shells and filters share the
// same instance origin but each has a distinct vertex extent.
const bounds = new WeakMap()
function vertices(mesh) {
  let box = bounds.get(mesh.geometry)
  if (!box) {
    box = new Box3().setFromBufferAttribute(mesh.geometry.attributes.position)
    bounds.set(mesh.geometry, box)
  }
  return box
}
function primitive(mesh, index) {
  const m = mesh.matrixWorld.clone()
  if (mesh.isInstancedMesh) {
    const instance = new Matrix4()
    mesh.getMatrixAt(index, instance)
    if (!instance.determinant()) return
    m.multiply(instance)
  }
  return vertices(mesh).clone().applyMatrix4(m)
}
function tipBounds(group, index) {
  const shell = new Box3()
  const passes = []
  for (const o of group) {
    const box = primitive(o, index)
    if (!box) continue
    shell.union(box)
    passes.push(box)
  }
  if (!passes.length) return
  const lip = shell.getCenter(new Vector3())
  lip.y = shell.max.y
  return { lip, passes, length: shell.max.y - shell.min.y }
}
function near(mmValue, expected, tolerance = 0.001) {
  if (Math.abs(mmValue - expected) <= tolerance) return
  assert.fail('Mesh position in mm: ' + mmValue + ' expected ' + expected + ' ± ' + tolerance)
}
function closestMetal(scene) {
  const result = []
  const limit = new Box3().setFromObject(scene, true).min.y
  scene.traverse((o) => {
    if (!o.isMesh) return
    const box = primitive(o)
    if (Math.abs(box.min.y - limit) < 1e-6) {
      const p = box.getCenter(new Vector3())
      p.y = box.min.y
      result.push(scene.worldToLocal(p))
    }
  })
  return result
}

async function verifyArray(part, count, variant) {
  const { machine, metal, ejector, mounted, batches, indexes, view } = await fixture(part, count, variant)
  const rest = count === 96 ? 10.9 : 6.8
  const nozzles = closestMetal(metal)
  assert.equal(nozzles.length, count)
  // Rest clearance and nozzle-axis checks use GLB bounds before any clips run.
  const plateBottom = new Box3().setFromObject(ejector, true).min.y
  const floor = metal.localToWorld(nozzles[0].clone()).y
  near((plateBottom - floor) * 1000, rest, 0.01)
  const shell = batches.map((b) => Array.from(b.instanceMatrix.array))
  const original = tipBounds(batches, 0)
  assert.equal(original.passes.length, variant.startsWith('filter') ? 3 : 2)
  assert.equal(indexes.length, count)
  assert.equal(new Set(indexes).size, count)
  if (count === 1) assert.equal(indexes[0], 95)
  const vacant = new Set(indexes)
  for (const time of [0, 1, 2, 1, 0, 1]) {
    view.apply(time)
    machine.root.updateMatrixWorld(true)
    const group = mounted.getObjectByName('replay-tips')
    const attached = time === 1
    assert.equal(!!group, attached)
    const height = new Box3().setFromObject(ejector, true).min.y
    near((height - plateBottom) * 1000, attached && count !== 96 ? 3.7 : 0)
    for (let i = 0; i < 96; i++) {
      for (const mesh of batches) {
        const matrix = new Matrix4()
        mesh.getMatrixAt(i, matrix)
        assert.equal(!matrix.determinant(), attached && vacant.has(i))
      }
    }
    if (!attached) {
      batches.forEach((b, i) => assert.deepEqual(Array.from(b.instanceMatrix.array), shell[i]))
      continue
    }
    assert.equal(group.children.length, batches.length)
    const remaining = new Set(nozzles)
    for (let i = 0; i < count; i++) {
      const {lip, length, passes} = tipBounds(group.children, i)
      for (const [j, box] of passes.entries()) {
        const expected = original.passes[j]
        near(box.min.clone().sub(lip).distanceTo(expected.min.clone().sub(original.lip)) * 1000, 0)
        near(box.max.clone().sub(lip).distanceTo(expected.max.clone().sub(original.lip)) * 1000, 0)
      }
      near((lip.y - height) * 1000, count === 96 ? -0.4 : 0, 0.01)
      near((length - original.length) * 1000, 0)
      const local = metal.worldToLocal(lip.clone())
      const nozzle = [...remaining].find(p => Math.hypot(p.x - local.x, p.z - local.z) < 0.0001)
      assert.ok(nozzle, 'GLB shell does not align with the model nozzle')
      near((local.y - nozzle.y) * 1000, 10.5, 0.01)
      remaining.delete(nozzle)
    }
    assert.equal(remaining.size, 0)
  }
  view.dispose()
  assert.equal(mounted.getObjectByName('replay-tips'), undefined)
  batches.forEach((b, i) => assert.deepEqual(Array.from(b.instanceMatrix.array), shell[i]))
}
for (const [part, count, sizes] of variants) {
  test(
    part +
      ' GLB overlap, passive lift, reversible ownership and return across ' +
      2 * sizes.length +
      ' shell variants',
    async () => {
      for (const size of sizes)
        for (const style of ['plain', 'filter']) await verifyArray(part, count, style + '-' + size + 'ul')
    },
  )
}
