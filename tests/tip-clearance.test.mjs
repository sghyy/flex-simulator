import test from 'node:test'
import assert from 'node:assert/strict'
import bounds from '../data/visual/tip-clearance.json' with { type: 'json' }

test('the registered mesh bounds contain six finite coordinates in ascending order', () => {
  assert.equal(Object.keys(bounds).length, 17)
  for (const boxes of Object.values(bounds))
    for (const box of boxes) {
      assert.equal(box.length, 6)
      assert.ok(box.every(Number.isFinite))
      for (let axis = 0; axis < 3; axis++) assert.ok(box[axis] <= box[axis + 3])
    }
})
