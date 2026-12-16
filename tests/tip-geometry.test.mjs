import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3, Group, InstancedMesh, Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hardware from '../src/flex/data/hardware.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { planTip } from '../src/flex/motion/tip.ts'
import { tipMotion, syncTipVisuals } from '../src/flex/visual/tip.ts'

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
  const d = new Devices()
  const mount = count === 8 ? 'right' : 'left'
  const slot = count === 96 ? 'C2+' : 'C2'
  const set = (slot, part) => d.reconcile(change(d.assembly, { kind: 'set', slot, part }))
  set(mount, part)
  if (count === 96) set('C2', 'adapter')
  set(slot, rackName)
  const tool = d.at(mount),
    rack = d.at(slot).labware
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
    source = child(root, rack.worldMm())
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
  const preview = (attach) => {
    const plan = planTip(d, tool.id, slot, 'A1', 'A1', attach)
    const clip = tipMotion(machine, plan)
    return { plan, clip }
  }
  return { d, tool, rack, machine, metal, mounted, ejector, original, batches, preview }
}

test('the rendered 1-channel shell overlaps the nozzle by 10.5 mm and lifts the ejector by 3.7 mm', async () => {
  const { machine, mounted, metal, ejector, preview } = await fixture('single50', 1, 'filter-50ul')
  const bottom = (obj) => new Box3().setFromObject(obj, true).min.y
  const rest = bottom(ejector) - bottom(metal)
  const { plan, clip } = preview(true)
  clip.sample(plan.contactMs)
  machine.root.updateMatrixWorld(true)
  const tip = mounted.getObjectByName('mounted-tip.A1')
  const lip = new Box3().setFromObject(tip, true).max.y
  const tenth = (m) => Math.round(m * 10000) / 10
  assert.deepEqual(
    {
      overlapMm: tenth(lip - bottom(metal)),
      ejectorRiseMm: tenth(bottom(ejector) - bottom(metal) - rest),
    },
    { overlapMm: 10.5, ejectorRiseMm: 3.7 },
  )
})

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
  const { machine, d, tool, rack, metal, ejector, mounted, batches, preview } = await fixture(
    part,
    count,
    variant,
  )
  const rest = count === 96 ? 10.9 : 6.8
  const nozzles = closestMetal(metal)
  assert.equal(nozzles.length, count)
  // Rest clearance and nozzle-axis checks use GLB bounds before any clips run.
  const plateBottom = new Box3().setFromObject(ejector, true).min.y
  const floor = metal.localToWorld(nozzles[0].clone()).y
  near((plateBottom - floor) * 1000, rest, 0.01)
  const shell = batches.map((b) => Array.from(b.instanceMatrix.array))
  const seats = Array.from({ length: 96 }, (_, i) => tipBounds(batches, i))
  const shape = seats[0]
  assert.equal(shape.passes.length, variant.startsWith('filter') ? 3 : 2)
  const original = rack.wells().map((w) => w.tip)
  let covered = 0
  for (const attach of [true, false]) {
    const { plan, clip } = preview(attach)
    const at = (ms) => {
      clip.sample(ms)
      machine.root.updateMatrixWorld(true)
      const group = mounted.getObjectByName(count === 1 ? 'mounted-tip.A1' : 'mounted-tips')
      const visible = !!group?.parent && group.visible
      const metalBottom = metal.localToWorld(nozzles[0].clone()).y
      const black = new Box3().setFromObject(ejector, true).min.y
      const rise = (black - metalBottom - plateBottom + floor) * 1000
      const before = ms < plan.contactMs
      assert.equal(visible, before ? !attach : attach)
      if (visible) {
        assert.equal(group.children.length, batches.length)
        if (count > 1)
          for (const mesh of group.children) {
            assert.ok(mesh.isInstancedMesh)
            assert.equal(mesh.count, count)
          }
      }
      const corners = []
      // The selected A1 rack pattern contains the first N seats in column-major
      // order. Match each mesh to its closest metal profile, regardless of how
      // the animation enumerates the contacts.
      const sampleAll = ms === plan.duration || Math.abs(ms - plan.contactMs) < 0.01
      const nodes = visible ? group.children : batches
      const probes = sampleAll
        ? Array.from({ length: count }, (_, i) => i)
        : count === 1
          ? [0]
          : [0, count - 1]
      const matches = new Set()
      for (const k of probes) {
        const tip = tipBounds(nodes, k)
        assert.equal(tip.passes.length, shape.passes.length)
        near((tip.length - shape.length) * 1000, 0)
        // Filter and both shell surfaces must remain rigid relative to the lip.
        for (const [i, box] of tip.passes.entries()) {
          const expected = shape.passes[i]
          near(box.min.clone().sub(tip.lip).distanceTo(expected.min.clone().sub(shape.lip)) * 1000, 0)
          near(box.max.clone().sub(tip.lip).distanceTo(expected.max.clone().sub(shape.lip)) * 1000, 0)
        }
        corners.push(tip.lip)
        if (visible) {
          const p = metal.worldToLocal(tip.lip.clone())
          const idx = nozzles.findIndex((n) => Math.hypot(n.x - p.x, n.z - p.z) < 0.0001)
          assert.notEqual(idx, -1)
          assert.ok(!matches.has(idx))
          matches.add(idx)
          near((p.y - nozzles[idx].y) * 1000, 10.5, 0.01)
          near((tip.lip.y - black) * 1000, count === 96 ? -0.4 : 0, 0.01)
          near((metalBottom - tip.lip.y + tip.length) * 1000, shape.length * 1000 - 10.5, 0.01)
        } else near(tip.lip.distanceTo(seats[k].lip) * 1000, 0)
      }
      const overlap = (corners[0].y - metalBottom) * 1000
      near(rise, Math.max(0, overlap - rest), 0.012)
      if (rise > 0.05 && rise < 3.6) covered++
      if (sampleAll) {
        for (let i = 0; i < 96; i++)
          for (const batch of batches) {
            const m = new Matrix4()
            batch.getMatrixAt(i, m)
            assert.equal(!m.determinant(), visible && i < count)
          }
      }
      return corners
    }
    // Authoritative state is unchanged while scrubbing or cancelling either direction.
    at(plan.contactMs)
    clip.reset()
    machine.root.updateMatrixWorld(true)
    near(
      (new Box3().setFromObject(ejector, true).min.y - plateBottom) * 1000,
      attach ? 0 : Math.max(0, 10.5 - rest),
    )
    assert.equal(original[0].parent, attach ? original[0].origin : tool)
    const times = [plan.contactMs - 1e-5, plan.contactMs, plan.duration]
    for (let t = 0; t < plan.duration; t += 1000 / 60) times.push(t)
    let last
    for (const t of times.sort((a, b) => a - b)) {
      const points = at(t)
      if (t === plan.contactMs - 1e-5) last = points
      if (t === plan.contactMs) {
        const sorted = (arr) =>
          arr.slice().sort((a, b) => (Math.abs(a.x - b.x) < 1e-6 ? a.z - b.z : a.x - b.x))
        const earlier = sorted(last)
        for (const [i, p] of sorted(points).entries()) near(earlier[i].distanceTo(p) * 1000, 0)
      }
    }
    clip.commit()
    plan.commit()
    syncTipVisuals(machine, d)
    machine.root.updateMatrixWorld(true)
    for (let i = 0; i < 96; i++) {
      const tip = original[i]
      assert.equal(tip.parent, attach && i < count ? tool : tip.origin)
      const location = machine.root.localToWorld(mm(tip.worldMm()))
      if (attach && i < count) {
        const p = metal.worldToLocal(location)
        assert.ok(nozzles.some((n) => Math.hypot(n.x - p.x, n.z - p.z) < 0.0001))
        near((p.y - nozzles[0].y) * 1000, 10.5, 0.01)
      } else near(location.distanceTo(seats[i].lip) * 1000, 0)
    }
  }
  assert.deepEqual(
    batches.map((b) => Array.from(b.instanceMatrix.array)),
    shell,
  )
  near((new Box3().setFromObject(ejector, true).min.y - plateBottom) * 1000, 0)
  if (count !== 96) assert.ok(covered > 0, 'No intermediate frame of passive travel')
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
