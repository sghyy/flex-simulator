import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { wares } from '../src/flex/runtime/assembly.ts'
import geometry from '../src/flex/data/spatial.json' with { type: 'json' }
import lock from '../data/upstream.lock.json' with { type: 'json' }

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
