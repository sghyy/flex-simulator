import test from 'node:test'
import assert from 'node:assert/strict'
import { home, travel } from '../src/flex/motion/gantry.ts'

test('mount withdrawal keeps the horizontal carriage fixed, including a coupled bridge', () => {
  for (const linked of [false, true]) {
    const start = { x: -90, y: -105, left: -13, right: linked ? -13 : -19, extension: -27 }
    const path = travel(start, 'retract', linked)
    assert.deepEqual(path.at(0), start)
    for (let ms = 0; ms < path.duration; ms += 8) {
      const pose = path.at(ms)
      assert.equal(pose.x, start.x)
      assert.equal(pose.y, start.y)
      if (linked) assert.equal(pose.left, pose.right)
    }
    assert.deepEqual(path.end, { ...home, x: start.x, y: start.y })
    assert.equal(travel(path.end, 'retract', linked).duration, 0)
    assert.deepEqual(travel(path.end, 'home', linked).end, home)
  }
})
