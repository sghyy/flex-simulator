import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Raycaster, SRGBColorSpace, Vector3 } from 'three'
import { shapeProfile } from '../src/flex/geometry/shape.ts'
import { createShapePool } from '../src/flex/geometry/shell.ts'
import { createSurfaceLayers } from '../src/flex/visual/surfaceLayers.ts'
import { buildLayout } from '../src/flex/playback/layout.ts'
import { createLayoutView } from '../src/flex/playback/layoutView.ts'

const dimensions = { xDimension: 127, yDimension: 85, zDimension: 14 }
const wells = { A1: { x: 12, y: 10, z: 1, depth: 13, diameter: 8 } }
const officialName = 'corning_6_wellplate_16.8ml_flat'
const event = (id, slotName, namespace, loadName) => ({
  commandType: 'loadLabware', params: { loadName, location: { slotName } },
  result: { labwareId: id, definition: { namespace, dimensions, wells } },
})

test('official fallback and custom namesakes share a shell, never a finish or a mark', async () => {
  const layout = buildLayout([
    event('user', 'D1', 'custom_beta', officialName),
    event('official', 'D2', 'opentrons', 'unknown_revision'),
    event('legacy', 'D3', undefined, officialName),
    event('other', 'C1', undefined, 'workshop_plate'),
  ], {})
  const machine = { root: new Group(), installed: new Map(), showroomPiece: () => assert.fail('unexpected GLB') }
  const view = await createLayoutView(machine, layout)
  const read = id => machine.installed.get(layout.wares.get(id).instance)
  const mesh = id => read(id).children[0]
  assert.equal(mesh('user').geometry, mesh('official').geometry)
  assert.equal(mesh('user').material, mesh('other').material)
  assert.equal(mesh('official').material, mesh('legacy').material)
  assert.notEqual(mesh('user').material, mesh('official').material)
  assert.equal(mesh('official').material.color.getHex(), 0xcbd0d4)
  assert.equal(mesh('official').material.map, null)
  assert.equal(mesh('user').material.color.getHex(), 0x393e44)
  assert.equal(read('user').userData.mouldCaster, true)
  assert.equal(read('official').userData.mouldCaster, true)
  view.dispose()
  assert.equal(machine.installed.size, 0)
})

function at(part, position, direction) {
  const ray = new Raycaster(new Vector3(...position).multiplyScalar(.001), new Vector3(...direction))
  ray.layers.set(1)
  return ray.intersectObject(part, true)[0]
}

test('the sign is upright on the local front plane only and the aperture stays open', () => {
  const pool = createShapePool()
  for (const d of [
    { dimensions, wells },
    { dimensions: { xDimension: 18, yDimension: 12, zDimension: 48 } },
    { extents: { total: { backLeftBottom: { x: -4, y: 3, z: -2 }, frontRightTop: { x: 64, y: -44, z: 1 } } } },
  ]) {
    const profile = shapeProfile(d)
    const [x0,y0,z0] = profile.min, [x1,y1,z1] = profile.max
    const x = (x0+x1)/2, y = (y0+y1)/2, z = (z0+z1)/2
    const part = pool.create(profile)
    const front = (u,v) => at(part,[u,v,20-y0],[0,0,-1])
    assert.equal(part.children.length, 1)
    assert.ok(Math.abs(front(x,z).point.z * 1000 + y0) < 1e-5)
    assert.ok(Math.abs(front(x,z).uv.x - .5) < 1e-5)
    assert.ok(front(x-1,z).uv.x < front(x+1,z).uv.x)
    assert.ok(front(x,z-.2).uv.y < front(x,z+.2).uv.y)
    assert.ok(front(x0+(x1-x0)*.14,z).uv.x < 0)
    assert.ok(front(x1-(x1-x0)*.14,z).uv.x > 1)
    assert.equal(at(part,[x,z,-20-y1],[0,0,1]).uv.y, 0)
    assert.equal(at(part,[x,z1+10,-y],[0,-1,0]).uv.y, 0)
    if (d.wells) assert.ok(Math.abs(at(part,[12,20,-10],[0,-1,0]).point.y - .001) < 1e-7)
  }
  pool.dispose()
})

test('one printed map survives inspection and handoff, then releases exactly once', t => {
  const calls = []
  const ctx = { fillRect() {}, fillText(...args) { calls.push(args) } }
  const previous = globalThis.document
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) }
  t.after(() => {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  })
  const pool = createShapePool()
  const owner = pool.create(shapeProfile({dimensions,wells}))
  const other = pool.create(shapeProfile({dimensions}))
  const plain = pool.create(shapeProfile({dimensions}), 'official')
  const mesh = owner.children[0], source = mesh.material, texture = source.map
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'CUSTOM LABWARE')
  assert.equal(texture.colorSpace, SRGBColorSpace)
  assert.equal(other.children[0].material.map, texture)
  assert.equal(plain.children[0].material.map, null)
  const layers = createSurfaceLayers()
  layers.inspect([owner])
  assert.equal(mesh.material.map, texture)
  assert.equal(mesh.material.depthWrite, false)
  assert.equal(mesh.material.opacity, .2)
  assert.equal(other.children[0].material.opacity, 1)
  layers.fade(owner, 0)
  assert.equal(mesh.material.opacity, 0)
  layers.fade()
  layers.inspect([])
  assert.equal(mesh.material, source)
  assert.equal(mesh.material.depthWrite, true)
  let disposed = 0
  texture.addEventListener('dispose', () => disposed++)
  layers.dispose()
  assert.equal(disposed, 0)
  pool.dispose()
  pool.dispose()
  assert.equal(disposed, 1)
})
