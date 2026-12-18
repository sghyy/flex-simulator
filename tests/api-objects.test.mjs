import assert from 'node:assert/strict'
import { test } from 'node:test'
import { API_VERSION, Liquid } from '../src/flex/api/values.ts'
import { Deck, slotName } from '../src/flex/api/deck.ts'
import { Devices } from '../src/flex/runtime/devices.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { Point, Location } from '../src/flex/runtime/spatial.ts'
import metadata from '../src/flex/data/objects.json' with { type: 'json' }
import geometry from '../src/flex/data/spatial.json' with { type: 'json' }
import lock from '../data/upstream.lock.json' with { type: 'json' }

function scene(name = 'full') {
  const devices = new Devices()
  devices.reconcile(change({}, { kind: 'preset', name }))
  return devices
}

test('object catalogue covers every rendered anchor, preserves mixed geometry and pins provenance', () => {
  assert.equal(metadata.sourceCommit, lock.commit)
  assert.deepEqual(Object.keys(metadata.definitions), Object.keys(geometry.definitions))
  let mixed = 0
  for (const [key, item] of Object.entries(metadata.definitions)) {
    const def = geometry.definitions[key]
    assert.equal(item.parameters.loadName, def.model)
    if (item.shapes.length > 1) {
      mixed++
      assert.equal(item.shapeByWell.length, def.wells.length)
    }
    for (let i = 0; i < def.wells.length; i++) {
      const shape = item.shapes[item.shapeByWell?.[i] ?? 0]
      assert.ok(Number.isFinite(shape.totalLiquidVolume))
      assert.ok(shape.diameter || (shape.xDimension && shape.yDimension))
    }
  }
  assert.equal(mixed, 6)
})

test('deck definitions are immutable, ordered independently of occupants and refresh on edits', () => {
  const devices = scene('empty')
  const deck = new Deck(devices)
  const names = 'D1 D2 D3 C1 C2 C3 B1 B2 B3 A1 A2 A3 D4 C4 B4 A4'.split(' ')
  assert.deepEqual([...deck], names)
  assert.deepEqual([...deck.__iter__()], names)
  assert.equal(deck.__len__(), 16)
  assert.deepEqual(deck.slots.map(slot => slot.id), names)
  assert.deepEqual(deck.calibration_positions, [])
  assert.equal(deck.highest_z, 0)
  assert.equal(deck.__getitem__({ key: 'D2' }), null)
  assert.equal(slotName(5), 'C2')
  assert.equal(slotName('12'), 'A3')
  assert.equal(slotName('d4'), 'D4')
  for (const key of [0, -1, '0', 13, '5.5', 'A01', 'C2+', null, '__proto__'])
    assert.throws(() => deck.__getitem__({ key }), { name: 'KeyError' })
  assert.deepEqual(deck.position_for({ slot: 1 }), new Location(new Point(), 'D1'))
  assert.deepEqual(deck.get_slot_center({ slot: 'A4' }), new Point(556, 364, 14.5))
  assert.throws(() => { deck.get_slot_definition({ slot: 1 }).position[0] = 7 }, TypeError)
  devices.reconcile(change({}, { kind: 'preset', name: 'full' }))
  assert.equal(deck.highest_z, 132)
  assert.equal(deck.__getitem__({ key: 'A1' }), devices.at('B1'))
  assert.equal(deck.left_of({ slot: 'B1' }), null)
  assert.equal(deck.right_of({ slot: 'A3' }), null)
  assert.equal(deck.left_of({ slot: 'C2' }), devices.at('C1'))
  assert.equal(deck.right_of({ slot: 'C1' }), devices.spatial.labware('C2'))
  assert.equal(deck.__getitem__({ key: 'A3' }), devices.spatial.labware('A3+'))
  assert.equal(deck.__getitem__({ key: 'A3' }).parent, 'A3')
  assert.equal(deck.__getitem__({ key: 'D4' }).parent, 'D4')
  assert.equal(deck.__getitem__({ key: 'A4' }), devices.spatial.labware('A4'))
  const filtered = new Deck(devices, obj => obj === devices.at('C1') ? obj : null)
  assert.equal(filtered.__getitem__({ key: 'C1' }), devices.at('C1'))
  assert.equal(filtered.__getitem__({ key: 'C2' }), null)
  devices.reconcile({})
  assert.equal(deck.highest_z, 0)
})

test('labware indexing and grouping preserve well identity across aliases and slices', () => {
  const plate = scene().spatial.labware('C2')
  const first = plate.__getitem__({ key: 'A1' })
  assert.equal(plate.well({ idx: 0 }), first)
  assert.equal(plate.well({ idx: -1 }), plate.wells_by_name().H12)
  assert.equal(plate.wells_by_index().A1, first)
  assert.equal(plate.rows_by_index().A[0], first)
  assert.equal(plate.columns_by_index()['1'][0], first)
  assert.equal(plate.columns_by_name()['1'], plate.columns({ args: [0] })[0])
  assert.equal(plate.rows_by_name().A, plate.rows({ args: ['A'] })[0])
  assert.equal(plate.wells({ args: [] }), plate.wells())
  assert.deepEqual(plate.wells({ args: ['H12', 'A1', 'A1'] }), [plate.well({ idx: -1 }), first, first])
  assert.equal(plate.rows().length, 8)
  assert.equal(plate.columns().length, 12)
  assert.throws(() => plate.rows({ args: [0, 'B'] }), { name: 'TypeError' })
  assert.throws(() => plate.columns({ args: [1.5] }), { name: 'TypeError' })
  assert.throws(() => plate.wells({ args: [96] }), { name: 'IndexError' })
  assert.throws(() => plate.__getitem__({ key: '__proto__' }), { name: 'KeyError' })
  assert.throws(() => { plate.rows()[0][0] = null }, TypeError)
  assert.throws(() => { plate.parameters.loadName = 'other' }, TypeError)
  assert.equal(plate.is_adapter, false)
  assert.equal(plate.separate_calibration, false)
  assert.equal(plate.magdeck_engage_height, null)
  assert.equal(plate.name, plate.parameters.loadName)
  assert.equal(plate.uri, [plate.namespace, plate.load_name, plate.version].join('/'))
  assert.deepEqual(plate.quirks, [])
  assert.throws(() => plate.tip_length, { name: 'LabwareIsNotTipRackError' })
})

test('location snapshots use the plate reference frame and preserve symbolic relative targets', () => {
  const devices = scene()
  const plate = devices.spatial.labware('C2').bindLabel('Preview')
  const well = plate.well({ idx: 0 })
  assert.equal(plate.api_version, API_VERSION)
  assert.equal(well.api_version, API_VERSION)
  assert.equal(well.display_name, 'A1 of Preview on slot C2')
  assert.equal(well.width, null)
  assert.equal(well.length, null)
  assert.equal(well.diameter, 6.858)
  assert.equal(well.max_volume, 360)
  assert.equal(well.top().labware, well)
  assert.equal(well.top().point.z, well.bottom().point.z + well.depth)
  assert.deepEqual(plate.calibrated_offset, new Point(...plate.worldMm()))
  assert.deepEqual(well.bottom().point, new Point(...well.worldMm()))
  assert.deepEqual(well.center().point, well.from_center_cartesian(new Point()))
  assert.deepEqual(well.center().move(new Point(0, 0, well.depth / 2)).point, well.top().point)
  assert.equal(well.meniscus()._meniscus_tracking, 'end')
  assert.throws(() => well.meniscus({ target: 'bad' }), { name: 'InvalidMeniscusTarget' })
  assert.throws(() => well.bottom({ z: Infinity }), { name: 'ValueError' })
  const bare = scene('showcase').spatial.labware('B1')
  assert.throws(() => bare.well({ idx: 0 }).depth, { name: 'MissingWellGeometry' })
  assert.throws(() => bare.uri, { name: 'MissingLabwareDefinition' })
  devices.reconcile({})
  assert.throws(() => well.center(), /detached/i)
  assert.throws(() => plate.columns(), /Detached/)
})

test('virtual annotations are per instance, distinguish empty from unknown and reject partial changes', async () => {
  const plate = scene().spatial.labware('C2')
  const other = scene().spatial.labware('C2')
  const label = new Liquid({ name: 'Preview' })
  const [a, b] = plate.wells()
  assert.equal(a.has_tracked_liquid(), false)
  assert.throws(() => a.current_liquid_volume(), { name: 'LiquidHeightUnknownError' })
  await plate.load_empty({ wells: [a] })
  assert.equal(a.current_liquid_volume(), 0)
  assert.equal(a.has_tracked_liquid(), true)
  const volume = b.max_volume
  await b.load_liquid({ liquid: label, volume })
  assert.equal(b.virtualLiquid.liquid, label)
  assert.equal(b.current_liquid_volume(), volume)
  assert.equal(other.well({ idx: 1 }).has_tracked_liquid(), false)
  for (const bad of [NaN, -1, Infinity, b.max_volume + 1]) {
    await assert.rejects(plate.load_liquid_by_well({ liquid: label, volumes: new Map([[a, volume], [b, bad]]) }))
    assert.equal(a.current_liquid_volume(), 0)
    assert.equal(b.current_liquid_volume(), volume)
  }
  await assert.rejects(plate.load_empty({ wells: [b, other.well({ idx: 1 })] }), { name: 'KeyError' })
  assert.equal(b.current_liquid_volume(), volume)
  assert.throws(() => { b.virtualLiquid.volume = 0 }, TypeError)
})

test('existing children bind only on exact match and rack inventory updates refresh only that identity', async () => {
  const devices = scene('vacuum')
  const parent = devices.spatial.labware('D2')
  const child = parent.child
  assert.equal(parent.is_adapter, true)
  await assert.rejects(parent.load_labware({ name: child.load_name, version: -1 }), { name: 'LabwareNotLoadedError' })
  await assert.rejects(parent.load_labware({ name: child.load_name, lid: 'missing' }), { name: 'LidNotLoadedError' })
  assert.equal(await parent.load_labware({ name: child.load_name, lid: child.child.load_name }), child)
  const old = child.next_tip().tip
  assert.equal(child.tip_length, child.parameters.tipLength)
  assert.equal(child.next_tip({ num_tips: 96 }), old.origin)
  assert.throws(() => child.next_tip({ nozzle_map: {} }), { name: 'UnsupportedNozzleMap' })
  const other = devices.spatial.labware('D4')
  const unchanged = other.next_tip().tip
  let busy = true
  let revisions = 0
  devices.spatial.addChangeHook(() => { if (busy) throw new Error('busy') }, () => revisions++)
  await assert.rejects(child.set_empty(), /busy/)
  assert.equal(child.next_tip().tip, old)
  busy = false
  await child.set_empty()
  await child.set_empty()
  assert.equal(old.valid, false)
  assert.equal(other.next_tip().tip, unchanged)
  assert.equal(child.next_tip(), null)
  assert.equal(revisions, 1)
  assert.equal(devices.spatial.hasMissingTips, true)
  await child.reset()
  assert.equal(devices.spatial.hasMissingTips, false)
  assert.notEqual(child.next_tip().tip, old)
  assert.equal(old.valid, false)
  assert.equal(revisions, 2)
  await assert.rejects(parent.reset(), { name: 'LabwareIsNotTipRackError' })
})
