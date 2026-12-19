import { createLayoutView } from '../src/flex/playback/layoutView.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Group, Raycaster, Vector3 } from 'three'
import { matchingPart } from '../src/flex/geometry/catalogue.ts'
import { shapeProfile } from '../src/flex/geometry/shape.ts'
import { createShapePool } from '../src/flex/geometry/shell.ts'
import { buildLayout } from '../src/flex/playback/layout.ts'
import catalogue from '../src/flex/data/spatial.json' with { type: 'json' }
import objects from '../src/flex/data/objects.json' with { type: 'json' }

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' ≠ ' + b)
const record = (labwareId, location, definition) => ({
  commandType: 'loadLabware', params: { loadName: 'sample', location }, result: { labwareId, definition },
})
const outline = {
  extents: { total: { backLeftBottom: { x: -4, y: 3, z: -2 }, frontRightTop: { x: 64, y: -44, z: 19 } } },
  features: { slotFootprintAsChild: { backLeft: { x: 1, y: 0 }, frontRight: { x: 61, y: -41 }, z: -1 } },
}
const mixed = { ...outline, wells: {
  arc: { x: 10, y: -11, diameter: 12, z: 1, depth: 18, shape: 'circular' },
  box: { x: 40, y: -26, xDimension: 30, yDimension: 16, z: 8, depth: 10, shape: 'rectangular' },
} }

function surface(mesh, x, y) {
  const pick = new Raycaster(new Vector3(x / 1000, 1, -y / 1000), new Vector3(0,-1,0))
  pick.layers.set(1)
  return pick.intersectObject(mesh, true)[0]?.point.y * 1000
}

test('nonzero origin, true mixed apertures and independent local floors, measured by raycasting', () => {
  const pool = createShapePool()
  const group = pool.create(shapeProfile(mixed))
  const bounds = new Box3().setFromObject(group)
  const actual = [...bounds.min.toArray(), ...bounds.max.toArray()]
  const expected = [-4, -2, -3, 64, 19, 44]
  expected.forEach((v, i) => near(actual[i] * 1000, v))
  near(surface(group, 10, -11), 1)
  near(surface(group, 15.99, -11), 1)
  near(surface(group, 16.01, -11), 19)
  near(surface(group, 15, -16), 19)
  near(surface(group, 40, -26), 8)
  near(surface(group, 54.99, -33.99), 8)
  near(surface(group, 40, -34.01), 19)
  near(surface(group, 55.01, -26), 19)
  near(surface(pool.create(shapeProfile(outline)), 10, -11), 19)
  pool.dispose()
})

test('same catalogue name and footprint do not override file holes, origin or revision', () => {
  const model = 'corning_6_wellplate_16.8ml_flat'
  const entry = catalogue.definitions[model]
  const [xDimension,yDimension,zDimension] = entry.size
  const definition = {
    namespace: 'opentrons', version: entry.version, dimensions: { xDimension,yDimension,zDimension },
    wells: Object.fromEntries(entry.wells.map(([id,x,y,z,depth]) =>
      [id, { x,y,z,depth, ...objects.definitions[model].shapes[0] }])),
  }
  const match = d => matchingPart(model, d, shapeProfile(d))
  assert.equal(match(definition), model)
  for (const changes of [{ diameter: 32 }, { x: 22 }, { z: 1 }, { depth: 4 }, { shape: 'rectangular' }]) {
    const copy = structuredClone(definition)
    Object.assign(copy.wells.A1, changes)
    assert.equal(match(copy), undefined)
  }
  for (const changes of [{ wells: {} }, { version: 99 }, { namespace: 'custom' }, outline]) {
    assert.equal(match({ ...definition, ...changes }), undefined)
  }
})

test('explicit local footprint anchors and parenting are independent of shared draw resources', async () => {
  const base = { ...outline, features: { ...outline.features, slotFootprintAsParent: {
    z: 18, backLeft: { x: 4, y: 1 }, frontRight: { x: 64, y: -40 },
  } } }
  const copy = { ...mixed, wells: { box: mixed.wells.box, arc: mixed.wells.arc } }
  const layout = buildLayout([
    record('base', { slotName: 'D1' }, base),
    record('child', { labwareId: 'base' }, mixed),
    record('copy', { slotName: 'D2' }, copy),
  ], {})
  assert.deepEqual(layout.wares.get('base').position, [-1,41,1])
  assert.deepEqual(layout.wares.get('child').position, [2,42,20])
  const machine = { root: new Group(), installed: new Map() }
  const view = await createLayoutView(machine, layout)
  const mesh = key => machine.installed.get(layout.wares.get(key).instance)
  const a = mesh('child'), b = mesh('copy')
  assert.equal(a.parent,mesh('base'))
  assert.equal(b.parent,machine.root)
  assert.notEqual(a,b)
  assert.equal(a.children[0].geometry,b.children[0].geometry)
  assert.notEqual(a.children[0].geometry,mesh('base').children[0].geometry)
  a.visible = false
  assert.equal(b.visible,true)
  let freed = 0
  for (const prop of ['geometry','material']) a.children[0][prop].addEventListener('dispose', () => freed++)
  view.dispose()
  view.dispose()
  assert.equal(freed,2)
  assert.equal(machine.installed.size,0)
})

test('invalid contours do not enter triangulation without a diagnostic', () => {
  const d = structuredClone(mixed)
  d.wells.edge = { x: 63, y: -10, z: 2, depth: 8, diameter: 4 }
  d.wells.overlap = { ...d.wells.arc }
  const result = shapeProfile(d)
  assert.equal(result.notes.length, 2)
  assert.equal(result.holes.length,2)
  assert.throws(() => shapeProfile({}), /Missing dimensions/)
})

test('a custom profile uses its own shell even when a registered asset has the same name', async () => {
  const model = 'corning_6_wellplate_16.8ml_flat'
  const { version, size: [xDimension,yDimension,zDimension] } = catalogue.definitions[model]
  const event = record('distinct', { slotName: 'D2' }, {
    namespace:'opentrons',version,dimensions:{xDimension,yDimension,zDimension},
    wells:{ one: { x: 12, y: 9, diameter: 5, z: 1, depth: zDimension-1 } },
  })
  event.params.loadName = model
  const layout = buildLayout([event],{})
  const machine = { root: new Group(), installed: new Map(),
    showroomPiece: () => assert.fail('should not need a GLB') }
  const view = await createLayoutView(machine,layout)
  const part = machine.installed.get(layout.wares.get('distinct').instance)
  assert.equal(part.name,'analysis-geometry')
  assert.deepEqual(layout.approximated,[model])
  assert.deepEqual(layout.assembly,{})
  view.dispose()
})

test('unknown tip-shaped geometry never borrows a dedicated asset when wells differ', () => {
  const {model,version,size: [xDimension,yDimension,zDimension]} = catalogue.definitions['plain-200ul']
  const definition = { namespace:'opentrons', version, parameters:{isTiprack:true},
    dimensions:{xDimension,yDimension,zDimension}, wells:{} }
  assert.equal(matchingPart(model,definition,shapeProfile(definition)),undefined)
})

test('384 openings keep their local bottoms in one visible draw', () => {
  const d = { dimensions: { xDimension: 120, yDimension: 80, zDimension: 12 }, wells: {} }
  for (let i=0; i<384; i++) {
    const x=(i%24)*5+2.5, y=Math.floor(i/24)*5+2.5, z=1+i%4
    d.wells[i] = { x,y,z,diameter: 3,depth: 12-z }
  }
  const pool = createShapePool()
  const group = pool.create(shapeProfile(d))
  assert.equal(group.children.length,1)
  for (const i of [0,19,198,250,383]) {
    const { x,y,z } = d.wells[i]
    near(surface(group,x,y),z)
  }
  pool.dispose()
})
