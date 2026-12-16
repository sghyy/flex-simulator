import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Box3, Group, InstancedMesh, Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import hardware from '../src/flex/data/hardware.ts'
import { change, tips } from '../src/flex/runtime/assembly.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { planTip } from '../src/flex/motion/tip.ts'
import { tipMotion, syncTipVisuals } from '../src/flex/visual/tip.ts'
import { home } from '../src/flex/motion/gantry.ts'

const mm = ([x, y, z]) => new Vector3(x, z, -y).multiplyScalar(0.001)
const close = (a, b) => assert.ok(a.distanceTo(b) < 1e-7, JSON.stringify({ a, b }))
function setup(part = 'single50', variant = 'filter-50ul', mount = 'left', adapter = false) {
  const d = new Devices()
  const slot = adapter ? 'C2+' : 'C2'
  const set = (slot, part) => d.reconcile(change(d.assembly, { kind: 'set', slot, part }))
  set(mount, part)
  if (adapter) set('C2', 'adapter')
  set(slot, variant)
  const tool = d.at(mount)
  const rack = d.at(slot).labware
  const run = (attach = true, well = 'A1', nozzle = 'A1') => planTip(d, tool.id, slot, well, nozzle, attach)
  return { d, tool, rack, run, set }
}

test('visual parent switches at the common marker without a jump or early state change', () => {
  const { d, tool, rack, run } = setup()
  const well = rack.wells_by_name().A1,
    tip = well.tip
  for (const attach of [true, false]) {
    const plan = run(attach)
    assert.deepEqual(plan.at(0).pose, home)
    assert.deepEqual(plan.at(plan.duration).pose, home)
    assert.equal(plan.at(plan.contactMs - 1).attached, !attach)
    assert.equal(plan.at(plan.contactMs).attached, attach)
    close(mm(plan.at(plan.contactMs - 1).positionMm), mm(plan.at(plan.contactMs).positionMm))
    for (const hz of [30, 60, 120])
      for (let ms = 0; ms < plan.duration; ms += 1000 / hz) {
        const frame = plan.at(ms)
        assert.ok(Object.values(frame.pose).every(Number.isFinite))
        assert.equal(frame.parentId, frame.attached ? tool.id : well.id)
        assert.equal(well.has_tip, attach)
      }
    assert.equal(plan.at(Infinity).attached, attach)
    const seated = plan.at(plan.contactMs)
    assert.equal(seated.overlapMm, 10.5)
    assert.ok(Math.abs(seated.ejectorMm - 3.7) < 1e-8)
    const early = plan.at(attach ? plan.entryMs : plan.duration - plan.entryMs)
    assert.ok(Math.abs(early.ejectorMm) < 1e-8)
    plan.commit()
    plan.commit()
    close(mm(tip.worldMm()), mm(plan.at(plan.duration).positionMm))
    assert.equal(tip.lengthMm, 57.9)
    assert.ok(Math.abs(tip.worldMm()[2] - tip.outletWorldMm()[2] - 57.9) < 1e-8)
    if (attach) {
      const marker = d.spatial.anchorMm(tool, 'A1')
      assert.ok(Math.abs(tip.localMm[2] - tool.anchors.A1[2] - 10.5) < 1e-8)
      assert.ok(Math.abs(marker[2] - tip.outletWorldMm()[2] - 47.4) < 1e-8)
    }
    assert.equal(tip.parent, attach ? tool : well)
    assert.equal(d.spatial.tipAt(tool, 'A1'), attach ? tip : undefined)
  }
})

test('tip mesh previews validate slot, identity, model, nozzle, occupancy and stale ownership', () => {
  const { run, set, d, tool } = setup()
  assert.throws(() => run(false), { name: 'TipNotAttached' })
  assert.throws(() => run(true, 'Z99'), { name: 'UnknownWell' })
  assert.throws(() => run(true, 'A1', 'H1'), { name: 'MissingNozzle' })
  assert.throws(() => setup('single50', 'plain-1000ul').run(), { name: 'IncompatibleTipRack' })
  set('C2+', 'lid')
  assert.throws(() => run(), { name: 'InaccessibleTipRack' })
  set('C2+', null)
  const plan = run()
  set('A1', 'rack')
  assert.throws(() => plan.commit(), { name: 'StaleLayout' })
  assert.equal(d.spatial.tipAt(tool, 'A1'), undefined)
  run().commit()
  assert.throws(() => run(true, 'H1'), { name: 'OccupiedNozzle' })
  assert.throws(() => run(false, 'H1'), { name: 'TipNotAttached' })
  assert.throws(() => run(true, 'A1'), { name: 'TipNotPresent' })
  run(false).commit()
})

test('multi-channel assets expose individual registered markers and reject unsupported layouts', () => {
  const { run } = setup('eight1000', 'plain-1000ul', 'right')
  assert.throws(() => run(true, 'B1', 'A1'), { name: 'UnsupportedTipArray' })
  const plan = run(true, 'C2', 'C1')
  plan.commit()
  assert.equal(plan.tip.nozzle, 'C1')
  assert.equal(plan.matches.length, 8)
  assert.equal(plan.matches[0].tip.origin.well_name, 'C2')
  assert.throws(() => run(true, 'A1', 'A1'), { name: 'OccupiedNozzle' })
  run(false, 'C2', 'C1').commit()
  const head = setup('head1000', 'plain-1000ul')
  assert.throws(() => head.run(), { name: 'MissingTipRackAdapter' })
  const adapter = setup('head1000', 'plain-1000ul', 'left', true)
  assert.throws(() => adapter.run(true, 'A1', 'liftFrontLeft'), { name: 'MissingNozzle' })
  assert.throws(
    () => adapter.d.spatial.attachTip(adapter.rack.wells()[0].tip, adapter.tool, 'liftFrontLeft'),
    /Missing nozzle/,
  )
  const p = adapter.run(true, 'H12', 'H12')
  const f = p.at(p.contactMs)
  assert.equal(f.pose.left, f.pose.right)
  assert.equal(p.tip.origin.index, 95)
  assert.equal(p.matches.length, 96)
})

// Mirror the mount hierarchy and all instancing passes (two shell primitives
// and an optional filter) without creating a WebGL context.
async function scene(tool, rack) {
  const root = new Group()
  const bind = (parent, xyz) => {
    const group = new Group()
    parent.add(group)
    if (xyz) group.position.copy(mm(xyz))
    return group
  }
  const y = bind(root, hardware.mounts.gantry)
  const x = bind(y, hardware.mounts.carriage)
  const anchors = new Map()
  for (const name of ['left', 'right', 'extension'])
    anchors.set(name, bind(name === 'extension' ? x : bind(x), hardware.mounts[name]))
  const mounted = bind(anchors.get(tool.mount))
  const ejector = bind(mounted)
  ejector.name = 'ejector1'
  const source = bind(root, rack.worldMm())
  const installed = new Map([
    [tool.id, mounted],
    [rack.id, source],
  ])
  const file = new URL('../public/models/local/tip-' + rack.device.part + '.glb', import.meta.url)
  const bytes = readFileSync(file)
  const gltf = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    '',
  )
  gltf.scene.updateMatrixWorld(true)
  const batches = []
  gltf.scene.traverse((obj) => {
    if (!obj.isMesh) return
    const batch = new InstancedMesh(obj.geometry, obj.material, 96)
    batch.name = 'tips.' + rack.device.part
    hardware.seatsMm.forEach((v, i) =>
      batch.setMatrixAt(i, new Matrix4().makeTranslation(mm(v)).multiply(obj.matrixWorld)),
    )
    source.add(batch)
    batches.push(batch)
  })
  const matrices = () => batches.map((b) => Array.from(b.instanceMatrix.array))
  const dispose = () =>
    batches.forEach((b) => {
      b.geometry.dispose()
      b.material.dispose()
      b.dispose()
    })
  return { root, anchors, installed, source, mounted, batches, matrices, dispose }
}

test('all eight shipped tip GLBs stay registered when changing parents away from the first slot', async () => {
  for (const variant of tips) {
    const large = /-(?:1000|200)ul$/.test(variant)
    const { run, tool, rack } = setup(large ? 'single1000' : 'single50', variant, large ? 'right' : 'left')
    const machine = await scene(tool, rack)
    const before = machine.matrices()
    const plan = run(true, 'H12')
    const clip = tipMotion(machine, plan)
    for (const ms of [plan.contactMs, plan.duration]) {
      clip.sample(ms)
      const node = machine.mounted.getObjectByName('mounted-tip.A1')
      assert.equal(node.children.length, variant.startsWith('filter') ? 3 : 2)
      const bounds = new Box3().setFromObject(node)
      const top = bounds.getCenter(new Vector3())
      top.y = bounds.max.y
      close(top, mm(plan.at(ms).positionMm))
      machine.matrices().forEach((m, i) => {
        assert.deepEqual(m.slice(0, -16), before[i].slice(0, -16))
        assert.equal(new Matrix4().fromArray(m.slice(-16)).determinant(), 0)
      })
    }
    clip.reset()
    assert.deepEqual(machine.matrices(), before)
    machine.dispose()
  }
})

test('seeking, cancel, return and detach restore every matrix in all instancing passes', async () => {
  const { run, d, tool, rack, set } = setup()
  const machine = await scene(tool, rack)
  const before = machine.matrices()
  const tip = rack.wells()[0].tip
  const plan = run()
  const clip = tipMotion(machine, plan)
  for (const ms of [
    0,
    plan.contactMs,
    plan.duration,
    plan.contactMs - 1,
    plan.contactMs,
    plan.contactMs + 1200,
  ]) {
    clip.sample(ms)
    const frame = plan.at(ms)
    const node = machine.mounted.getObjectByName('mounted-tip.A1')
    assert.equal(!!node, frame.attached)
    if (node) {
      assert.equal(node.children.length, 3)
      for (const mesh of node.children) close(mesh.getWorldPosition(new Vector3()), mm(frame.positionMm))
    }
    machine.matrices().forEach((m, i) => {
      assert.deepEqual(m.slice(16), before[i].slice(16))
      const matrix = new Matrix4().fromArray(m)
      assert.equal(matrix.determinant() === 0, frame.attached)
    })
  }
  clip.reset()
  assert.equal(machine.mounted.children.filter((c) => c.name.startsWith('mounted-tip.')).length, 0)
  assert.deepEqual(machine.matrices(), before)
  assert.equal(tip.parent, tip.origin)
  clip.commit()
  plan.commit()
  syncTipVisuals(machine, d)
  assert.equal(machine.mounted.children.filter((c) => c.name.startsWith('mounted-tip.')).length, 1)
  const back = run(false)
  const reverse = tipMotion(machine, back)
  reverse.sample(back.duration)
  assert.deepEqual(machine.matrices(), before)
  reverse.reset()
  assert.equal(machine.mounted.children.filter((c) => c.name.startsWith('mounted-tip.')).length, 1)
  reverse.commit()
  back.commit()
  assert.deepEqual(machine.matrices(), before)
  assert.equal(machine.mounted.children.filter((c) => c.name.startsWith('mounted-tip.')).length, 0)
  d.spatial.attachTip(tip, tool, 'A1')
  syncTipVisuals(machine, d)
  assert.equal(machine.mounted.children.filter((c) => c.name.startsWith('mounted-tip.')).length, 1)
  set('left', null)
  machine.installed.delete(tool.id)
  syncTipVisuals(machine, d)
  assert.equal(machine.mounted.children.filter((c) => c.name.startsWith('mounted-tip.')).length, 0)
  assert.deepEqual(machine.matrices(), before)
  machine.dispose()
})
