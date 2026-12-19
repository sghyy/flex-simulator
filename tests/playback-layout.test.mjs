import { createLayoutView } from '../src/flex/playback/layoutView.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, Vector3, Box3 } from 'three'
import references from './fixtures/analyses.json' with { type: 'json' }
import {
  buildLayout, placementFor, addressOrigin,
} from '../src/flex/playback/layout.ts'

const reference = name => references.cases.find(c => c.name === name).analysis
const mount = (moduleId, model, slotName) => ({
  commandType: 'loadModule', params: { model, location: { slotName } }, result: { moduleId },
})
const shape = {
  dimensions: { xDimension: 100, yDimension: 80, zDimension: 20 },
  wells: { circle: { x: 12, y: 20, diameter: 6 }, rect: { x: 45, y: 12, xDimension: 20, yDimension: 6 } },
}
const item = (labwareId, location, definition = shape) => ({
  commandType: 'loadLabware',
  params: { location, loadName: 'sample-geometry' },
  result: { labwareId, definition },
})

test('recorded layout is isolated, stable by file ID and independent of the final summary', () => {
  assert.deepEqual(buildLayout([], {}).assembly, {})
  const { commands } = reference('wares')
  const layout = buildLayout(commands, { labware: [{ id: 'not-loaded' }] })
  assert.equal(layout.wares.size, 4)
  assert.deepEqual(layout.approximated, [])
  const [left, right, base, child] = layout.wares.values()
  assert.equal(left.part, right.part)
  assert.notEqual(left.instance, right.instance)
  assert.deepEqual(left.position, [0, 321, 0])
  assert.deepEqual(right.position, [164, 321, 0])
  assert.equal(child.parentId, base.id)
  assert.deepEqual(child.position, [328.3, 321, 4])
  assert.equal(layout.assembly['A3+'].id, child.instance)
  const moved = new Map([[base.id, [0, 107, 0]]])
  assert.deepEqual(placementFor(layout, child, { labwareId: base.id }, moved).position, [0.3, 107, 4])
  assert.deepEqual(child.position, [328.3, 321, 4])
  const covered = reference('covered')
  const [plate, lid] = buildLayout(covered.commands, covered).wares.values()
  assert.equal(lid.parentId, plate.id)
  assert.ok(Math.abs(lid.position[2] - 7.72) < 1e-6)
})

test('multiple independent module IDs and shared fixtures resolve to physical cutouts', () => {
  const pair = reference('pair')
  const independent = buildLayout(pair.commands, pair)
  assert.deepEqual([...independent.modules.values()], ['B1', 'D1'])
  assert.notEqual(independent.assembly.B1.id, independent.assembly.D1.id)
  const layout = buildLayout([
    mount('a', 'magneticBlockV1', 'A3'), mount('b', 'flexStackerModuleV1', 'A4'),
    item('constructor', { slotName: 'C4' }),
    item('hidden', { kind: 'inStackerHopper', moduleId: 'b' }),
    { commandType: 'moveLabware', params: { newLocation: 'wasteChuteLocation' }, result: {} },
    { commandType: 'moveToAddressableArea', params: { addressableAreaName: 'movableTrashD1' }, result: {} },
  ], { pipettes: [{ id: '__proto__', pipetteName: 'p50_single_flex', mount: 'left' }] })
  assert.equal(layout.assembly.A3.part, 'stackerMagnetic')
  assert.equal(layout.modules.get('a'), 'A3')
  assert.equal(layout.modules.get('b'), 'A3')
  assert.equal(layout.wares.get('hidden').offDeck, true)
  assert.equal(layout.pipettes.get('__proto__'), 'left')
  assert.equal(layout.assembly.left.part, 'single50')
  assert.equal(layout.assembly.C3.part, 'staging')
  assert.equal(layout.assembly.D1.part, 'trash')
  assert.equal(layout.assembly.D3.part, 'chute')
  assert.equal(layout.assembly.extension.part, 'grip')
  const ware = layout.wares.get('constructor')
  assert.deepEqual(ware.position, addressOrigin('C4'))
  assert.deepEqual(placementFor(layout, ware, 'wasteChuteLocation'), {
    position: addressOrigin('gripperWasteChute'), offDeck: true,
  })
  assert.equal(placementFor(layout, ware, 'offDeck').offDeck, true)
  assert.equal(placementFor(layout, ware, 'systemLocation').offDeck, true)
  const reader = buildLayout([
    mount('r', 'absorbanceReaderV1', 'A3'),
    { commandType: 'absorbanceReader/openLid', params: { moduleId: 'r' }, result: {} },
  ], {})
  assert.equal(reader.assembly.extension.part, 'grip')
  assert.equal(buildLayout([mount('v', 'vacuumModuleV1', 'A3')], {}).assembly.A3.part, 'vacuum')
  assert.throws(() => buildLayout([mount('?', 'unknown', 'D1')], {}), /Unknown Flex module/)
})

test('explicit origin, footprint, grip and offsets are preserved for embedded geometry', () => {
  const command = item('custom', { slotName: 'A4' }, {
    extents: { total: { backLeftBottom: { x: 0, y: 0, z: 0 }, frontRightTop: { x: 100, y: -80, z: 20 } } },
    features: { slotFootprintAsChild: { backLeft: { x: 0, y: 0 }, frontRight: { x: 100, y: -80 }, z: 0 } },
    gripHeightFromLabwareOrigin: 14,
  })
  command.result.offsetId = 'offset'
  const layout = buildLayout([command], { labwareOffsets: [{ id: 'offset', vector: { x: 1, y: 2, z: 3 } }] })
  const ware = layout.wares.get('custom')
  assert.equal(ware.width, 80)
  assert.equal(ware.height, 20)
  assert.deepEqual(ware.grip, [50, -40, 14])
  assert.deepEqual(ware.position, [493, 403, 17.5])
  assert.deepEqual(layout.approximated, ['sample-geometry'])
})

test('v2 nested origins do not accumulate the visible displacement of the base', () => {
  const layout = buildLayout([
    item('base', { slotName: 'D2' }, {
      dimensions: { xDimension: 156.5, yDimension: 93, zDimension: 132 },
      cornerOffsetFromSlot: { x: -14.25, y: -3.5, z: 0 },
    }),
    item('insert', { labwareId: 'base' }, {
      ...shape, stackingOffsetWithLabware: { default: { x: 0, y: 0, z: 121 } },
    }),
  ], {})
  assert.deepEqual(layout.wares.get('base').position, [149.75, -3.5, 0])
  assert.deepEqual(layout.wares.get('insert').position, [164, 0, 11])
})

test('a recorded lid stack has an addressable root with no extra mesh or height', async () => {
  const layout = buildLayout([{
    commandType: 'loadLidStack', params: { loadName: 'cover', location: { slotName: 'D1' } },
    result: {
      stackLabwareId: 'stack', labwareIds: ['base', 'cap'],
      definition: { ...shape, stackingOffsetWithLabware: { cover: { z: 13 } } },
    },
  }], {})
  assert.deepEqual(layout.approximated, ['cover'])
  assert.deepEqual(layout.wares.get('base').position, [0, 0, 0])
  assert.deepEqual(layout.wares.get('cap').position, [0, 0, 7])
  const machine = { root: new Group(), installed: new Map() }
  const view = await createLayoutView(machine, layout)
  const stack = machine.installed.get(layout.wares.get('stack').instance)
  assert.deepEqual(stack.children, [machine.installed.get(layout.wares.get('base').instance)])
  view.dispose()
  assert.equal(machine.installed.size, 0)
})

test('full shuttle address, slot and module ID select the same carrier parent on a shared cutout', async () => {
  const layout = buildLayout([
    mount('other', 'flexStackerModuleV1', 'A4'),
    mount('shared', 'magneticBlockV1', 'C3'),
    mount('owner', 'flexStackerModuleV1', 'C4'),
    item('carrier', { addressableAreaName: 'flexStackerModuleV1C4' }),
  ], {})
  const carrier = layout.wares.get('carrier')
  assert.equal(carrier.parentId, 'owner')
  assert.equal(carrier.slot, 'C4')
  assert.deepEqual(carrier.position, addressOrigin('flexStackerModuleV1C4'))
  assert.deepEqual(placementFor(layout, carrier, { slotName: 'C4' }),
    placementFor(layout, carrier, { moduleId: 'owner' }))
  assert.deepEqual(placementFor(layout, carrier, { addressableAreaName: 'flexStackerModuleV1A4' }),
    placementFor(layout, carrier, { moduleId: 'other' }))
  const root = new Group()
  const tower = new Group()
  root.add(tower)
  const machine = { root, installed: new Map([[layout.assembly.C3.id, tower]]) }
  const view = await createLayoutView(machine, layout)
  assert.equal(machine.installed.get(carrier.instance).parent, tower)
  view.dispose()
})

test('tower-created geometry is hidden at its own shuttle origin until the recorded reveal', async () => {
  const base = { ...shape, parameters: { loadName: 'base' } }
  const primary = {
    ...shape, parameters: { loadName: 'body' }, stackingOffsetWithLabware: { base: { z: 8 } },
  }
  const lid = {
    ...shape, parameters: { loadName: 'lid' }, stackingOffsetWithLabware: { body: { z: 3 } },
  }
  const params = { moduleId: 's' }
  const layout = buildLayout([
    mount('s', 'flexStackerModuleV1', 'A4'),
    { commandType: 'flexStacker/setStoredLabware', params, result: {
      adapterLabwareDefinition: base, primaryLabwareDefinition: primary, lidLabwareDefinition: lid,
      storedLabware: [{ adapterLabwareId: 'a', primaryLabwareId: 'p', lidLabwareId: 'l' }],
    } },
    { commandType: 'flexStacker/retrieve', params, result: { adapterId: 'a', labwareId: 'p', lidId: 'l' } },
    { commandType: 'flexStacker/fill', params, result: { addedLabware: [{ primaryLabwareId: 'new' }] } },
  ], {})
  assert.deepEqual([...layout.wares.keys()], ['a', 'p', 'l', 'new'])
  assert.deepEqual([...layout.wares.values()].map(w => w.parentId), ['s', 'a', 'p', 's'])
  const carrier = layout.wares.get('a')
  assert.deepEqual(carrier.position, addressOrigin('flexStackerModuleV1A4'))
  assert.deepEqual(placementFor(layout, carrier, { slotName: 'A4' }).position, carrier.position)
  assert.deepEqual(layout.wares.get('p').position, [489, 321, 43])
  assert.deepEqual(layout.wares.get('l').position, [489, 321, 60])
  assert.equal(layout.assembly.A4, undefined)
  const root = new Group()
  const tower = new Group()
  root.add(tower)
  const machine = { root, installed: new Map([[layout.assembly.A3.id, tower]]) }
  const view = await createLayoutView(machine, layout)
  for (const ware of layout.wares.values()) {
    assert.equal(ware.offDeck, true)
    assert.equal(machine.installed.get(ware.instance).visible, false)
  }
  assert.equal(machine.installed.get(carrier.instance).parent, tower)
  view.dispose()
  assert.equal(tower.children.length, 0)
  assert.equal(machine.installed.size, 1)
})

test('fallback meshes preserve local coordinates and dispose only their own resources', async () => {
  const layout = buildLayout([
    mount('module', 'magneticBlockV1', 'B2'),
    item('g', { moduleId: 'module' }),
    item('nested', { labwareId: 'g' }),
  ], {})
  const root = new Group()
  root.rotation.y = 0.4
  root.position.set(1, 2, 3)
  root.scale.setScalar(0.9)
  const parent = new Group()
  parent.position.set(0.16, 0, -0.21)
  root.add(parent)
  const machine = { root, installed: new Map([[layout.assembly.B2.id, parent]]) }
  const view = await createLayoutView(machine, layout)
  const first = layout.wares.get('g')
  const group = machine.installed.get(first.instance)
  assert.equal(group.parent, parent)
  assert.equal(machine.installed.get(layout.wares.get('nested').instance).parent, group)
  const local = root.worldToLocal(group.getWorldPosition(new Vector3()))
  const [x, y, z] = first.position
  assert.ok(local.distanceTo(new Vector3(x, z, -y).multiplyScalar(0.001)) < 1e-8)
  assert.ok(!new Box3().setFromObject(group).isEmpty())
  let disposed = 0
  const shell = group.children[0]
  shell.geometry.addEventListener('dispose', () => disposed++)
  shell.material.addEventListener('dispose', () => disposed++)
  view.dispose()
  view.dispose()
  assert.equal(disposed, 2)
  assert.equal(machine.installed.size, 1)
  assert.equal(parent.children.length, 0)
})

test('partial mesh load failures remove temporary groups and preserve existing groups', async () => {
  const layout = buildLayout([item('g', { slotName: 'D1' }), ...reference('wares').commands], {})
  const root = new Group()
  const installed = new Map([['original', root]])
  const showroomPiece = async () => { throw new Error('missing fixture') }
  await assert.rejects(createLayoutView({ root, installed, showroomPiece }, layout), /missing fixture/)
  assert.equal(root.children.length, 0)
  assert.equal(installed.size, 1)
})
