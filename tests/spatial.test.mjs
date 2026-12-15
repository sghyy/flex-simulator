import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { change, wares, tips } from '../src/flex/runtime/assembly.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { Labware, Well, Tip } from '../src/flex/runtime/spatial.ts'
import { home } from '../src/flex/motion/gantry.ts'
import geometry from '../src/flex/data/spatial.json' with { type: 'json' }
import lock from '../data/upstream.lock.json' with { type: 'json' }
import hardware from '../src/flex/data/hardware.json' with { type: 'json' }

function machine(name) {
  const d = new Devices()
  d.reconcile(change({}, { kind: 'preset', name }))
  return d
}
const set = (d, slot, part) => d.reconcile(change(d.assembly, { kind: 'set', slot, part }))
function close(a, b, tolerance = 1e-5) {
  assert.equal(a.length, 3)
  assert.ok(
    a.every((x, i) => Math.abs(x - b[i]) < tolerance),
    JSON.stringify({ a, b }),
  )
}

// Read the shipped binary directly. These assets are normalized with only
// translations. Fail if a future authoring tool changes that assumption.
function modelAnchors(file) {
  const b = readFileSync(new URL('../public/models/local/' + file + '.glb', import.meta.url))
  const g = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)))
  const anchors = new Map()
  function visit(i, x = 0, y = 0, z = 0) {
    const n = g.nodes[i]
    assert.ok(!n.rotation && !n.scale && !n.matrix, file)
    const [a, c, negativeB] = n.translation ?? [0, 0, 0]
    const p = [x + a * 1000, y - negativeB * 1000, z + c * 1000]
    if (n.name?.endsWith('_ANCHOR')) anchors.set(n.name, p)
    for (const j of n.children ?? []) visit(j, ...p)
  }
  for (const root of g.scenes[g.scene ?? 0].nodes) visit(root)
  return anchors
}

test('all 61 display geometries match shipped well and socket markers and the locked upstream catalogue', () => {
  assert.equal(geometry.sourceCommit, lock.commit)
  let marks = 0,
    grips = 0
  for (const [key, ware] of wares) {
    const def = geometry.definitions[key]
    assert.ok(lock.inputs['shared-data/labware/definitions/2/' + key + '/' + def.version + '.json'])
    const anchors = modelAnchors(ware.model)
    for (const [name, x, y, z] of def.wells) {
      const marker =
        key === 'opentrons_96_pcr_adapter'
          ? 'SOCKET_' + name + '_FLOOR_ANCHOR'
          : key === 'opentrons_96_well_aluminum_block'
            ? 'SOCKET_' + name + '_SEAT_ANCHOR'
            : 'WELL_' + name + '_ANCHOR'
      const point = anchors.get(marker)
      assert.ok(point, key + ' ' + marker)
      close(point, [x, y, z])
      marks++
    }
    if (anchors.has('GRIP_CENTER_ANCHOR')) {
      assert.equal(def.grip.source, 'model')
      close(anchors.get('GRIP_CENTER_ANCHOR'), def.grip.centerMm)
      const y = anchors.get('GRIP_POS_Y_FACE_ANCHOR')[1] - anchors.get('GRIP_NEG_Y_FACE_ANCHOR')[1]
      assert.ok(Math.abs(def.grip.widthMm - y) < 1e-5)
      grips++
    }
  }
  assert.equal(marks, 3021)
  assert.equal(grips, 13)
})

test('shared plates, child lids and mount axes use one Z-up frame', () => {
  const d = machine('optics')
  const { spatial } = d
  assert.equal(spatial.labware('B3'), undefined)
  const inner = spatial.labware('B3+')
  assert.ok(inner instanceof Labware)
  assert.equal(inner.parent, d.blockAt('B3'))
  close(inner.worldMm(), [328, 214, 35.34])
  close(spatial.labware('B4').worldMm(), [489, 214, 31])
  close(spatial.labware('C4').worldMm(), [492, 107, 14.5])
  close(spatial.worldMm(d.at('left')), [463.7, 433.3, 509.15])
  assert.equal(spatial.anchorMm(d.at('left'), '__proto__'), undefined)
  d.reconcile(change({}, { kind: 'preset', name: 'vacuum' }))
  assert.equal(inner.valid, false)
  const adapter = d.at('D2').labware
  const rack = d.at('D2+').labware
  const cover = d.at('D2++').labware
  assert.equal(cover.parent, rack)
  assert.equal(adapter.children[0], rack)
  assert.equal(rack.children[0], cover)
  close(adapter.localMm, [-14.25, -3.5, 0])
  close(cover.localMm, [0, 0, 84.75])
  close(cover.worldMm(), [164, 0, 95.75])
  assert.equal(cover.wells().length, 0)
  assert.equal(spatial.labware('C1'), undefined)
  assert.throws(() => inner.worldMm(), /detached/)
})

test('well IDs are scoped by instance, survive moves, and never revive detached handles', () => {
  const d = machine('full')
  const a = d.at('C2').labware
  const well = a.wells_by_name().A1
  assert.ok(well instanceof Well)
  assert.equal(a.wells()[0], well)
  assert.equal(well.parent, a)
  assert.ok(Object.isFrozen(well.localMm) && Object.isFrozen(a.sizeMm) && Object.isFrozen(a.wells()))
  const start = well.worldMm()
  set(d, 'D3+', null)
  const original = d.assembly
  const plan = d.spatial.transfer(a, 'D3+')
  assert.equal(plan.sourceParentId, 'C2')
  assert.equal(plan.targetParentId, d.at('D3').id)
  assert.equal(d.assembly, original)
  d.reconcile(plan.next)
  assert.equal(d.at('D3+').labware, a)
  assert.equal(a.wells_by_name().A1, well)
  assert.deepEqual(a.worldMm(), plan.toMm)
  close(well.worldMm(), [start[0] + 164, start[1] - 107, start[2]])
  set(d, 'C2', a.load_name)
  assert.notEqual(d.at('C2').labware.wells_by_name().A1.id, well.id)
  const saved = d.assembly
  set(d, 'D3+', null)
  d.reconcile(saved)
  assert.equal(well.valid, false)
  assert.throws(() => well.worldMm(), /detached/)
  assert.notEqual(d.at('D3+').labware.wells_by_name().A1, well)
})

test('a carry follows a temporary owner without altering committed occupancy', () => {
  const d = machine('optics')
  const a = d.at('C2').labware
  const initial = d.assembly
  const before = a.worldMm()
  const carry = d.spatial.carry(a)
  assert.equal(carry.parent, d.at('extension'))
  const pose = { ...home, x: 10, y: -20, extension: -3 }
  d.setPoseSource(() => pose)
  close(carry.worldMm(), [before[0] + 10, before[1] - 20, before[2] - 3])
  assert.deepEqual(a.worldMm(), before)
  assert.throws(() => carry.release('B2'))
  assert.equal(d.assembly, initial)
  const next = carry.release('A2')
  assert.equal(next.A2.id, a.id)
  assert.equal(a.mount, 'C2')
  d.reconcile(next)
  assert.equal(a.mount, 'A2')
  assert.throws(() => carry.worldMm(), /StaleLayout/)
  assert.throws(() => carry.release('A2'), /StaleLayout/)
  set(d, 'extension', null)
  assert.throws(() => d.spatial.carry(a), /GripperNotAttached/)
})

test('all eight variants expose independent tips in instancing order, bare racks remain empty', () => {
  const d = machine('showcase')
  for (const slot of ['B1', 'C2']) {
    const empty = d.at(slot).labware
    assert.equal(empty.wells().length, 96)
    assert.equal(empty.wells()[0].depthMm, undefined)
    assert.equal(empty.tips().length, 0)
    assert.deepEqual(empty.grip.centerMm, geometry.sharedRack.grip.centerMm)
  }
  for (const part of tips) {
    set(d, 'D2', part)
    const r = d.at('D2').labware
    assert.equal(r.tips().length, 96)
    const list = r.tips()
    assert.equal(new Set(list.map((t) => t.id)).size, 96)
    for (const [i, tip] of list.entries()) {
      assert.ok(tip instanceof Tip)
      assert.equal(tip.parent, r.wells()[i])
      assert.equal(tip.id, r.wells_by_name()[tip.origin.well_name].tip.id)
      close(
        tip.worldMm(),
        hardware.seatsMm[i].map((x, j) => x + (j === 0 ? 164 : 0)),
      )
    }
  }
})

test('a virtual tip has one parent, attachment ownership tracks the original tool identity', () => {
  const d = machine('optics')
  const rack = d.at('C2').labware
  const { A1, A2 } = rack.wells_by_name()
  const tip = A1.tip
  const tool = d.at('left')
  const valid = d.assembly
  assert.throws(() => d.spatial.attachTip(tip, tool, 'H12'), /Missing nozzle/)
  assert.throws(() => d.spatial.attachTip(tip, machine('optics').at('left'), 'A1'), /Foreign/)
  d.spatial.attachTip(tip, tool, 'A1')
  assert.equal(A1.has_tip, false)
  assert.equal(tip.parent, tool)
  assert.equal(tip.nozzle, 'A1')
  assert.equal(d.spatial.tipAt(tool, 'A1'), tip)
  assert.equal(rack.tips().length, 95)
  assert.throws(() => d.spatial.attachTip(A2.tip, tool, 'A1'), /Occupied/)
  assert.throws(() => d.spatial.attachTip(tip, d.at('right'), 'A1'), /Unavailable/)
  const p = tip.worldMm()
  const next = tip.worldMm({ ...home, x: -6, y: 4, left: -7 })
  close(next, [p[0] - 6, p[1] + 4, p[2] - 7])
  d.spatial.returnTip(tip)
  assert.equal(A1.tip, tip)
  assert.equal(d.spatial.tipAt(tool, 'A1'), undefined)
  assert.throws(() => d.spatial.returnTip(tip), /not attached/)
  d.spatial.attachTip(tip, tool, 'A1')
  set(d, 'left', null)
  d.reconcile(valid)
  assert.equal(A1.tip, tip)
  assert.equal(d.spatial.tipAt(d.at('left'), 'A1'), undefined)
  assert.equal(tool.valid, false)
})
