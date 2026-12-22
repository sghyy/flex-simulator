import library from '../src/flex/data/labwareLibrary.json' with {type:'json'}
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

// V4 shell scaling does not affect the independent datum subtree.
function modelAnchors(file) {
  const b = readFileSync(new URL('../public/models/local/' + file + '.glb', import.meta.url))
  const g = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)))
  const anchors = new Map()
  function visit(i, x = 0, y = 0, z = 0) {
    const n = g.nodes[i]
    if (n.name === 'shells') return
    assert.ok(!n.rotation && !n.scale && !n.matrix, file)
    const [a, c, negativeB] = n.translation ?? [0, 0, 0]
    const p = [x + a * 1000, y - negativeB * 1000, z + c * 1000]
    anchors.set(n.name, p)
    for (const j of n.children ?? []) visit(j, ...p)
  }
  for (const root of g.scenes[g.scene ?? 0].nodes) visit(root)
  return anchors
}

test('61 saved part keys retain all well centres, with independent datums for kits', () => {
  assert.equal(geometry.sourceCommit, lock.commit)
  let marks = 0, grips = 0, independent = 0
  for (const key of wares.keys()) {
    const def = geometry.definitions[key]
    assert.ok(lock.inputs['shared-data/labware/definitions/2/' + key + '/' + def.version + '.json'])
    const mould = library.models[key]
    const anchors = mould.inserts.length ? undefined : modelAnchors(mould.base[0])
    const entries = new Map(mould.wells.map(([id,x,y,j]) => [id,[x,y,mould.sections[j][0]]]))
    for (const [name, x, y, z] of def.wells) {
      close(entries.get(name), [x,y,z])
      if (anchors) {
        close(anchors.get('well.' + name), [x,y,z])
        independent++
      }
      marks++
    }
    if (def.grip?.source === 'model') {
      close(anchors.get('body.datum'), def.grip.centerMm)
      assert.equal(def.grip.widthMm, mould.size[1])
      grips++
    }
  }
  assert.equal(marks, 3021)
  assert.equal(independent, 2679)
  assert.equal(grips, 15)
})
