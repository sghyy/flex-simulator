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

const offset = Object.freeze({ x: -33, y: -20, left: -7, right: -11, extension: -18 })
const projected = { rightZ: 'right', leftZ: 'left', extensionZ: 'extension', x: 'x', y: 'y' }

test('home filters the physical order against every subset, preserving independent slides and carriage', () => {
  const all = Object.keys(projected)
  for (let mask = 0; mask < 32; mask++) {
    const wanted = all.filter((_, i) => mask & (1 << i))
    const homeAxes = wanted.toReversed()
    const expected = { ...offset }
    if (!wanted.length) wanted.push(...all) // OT3API.home treats an empty list like no filter.
    for (const key of wanted) expected[projected[key]] = 0
    const path = travel(offset, 'home', false, false, homeAxes)
    const order = []
    for (let ms = 0; ms < path.duration; ms += 8) {
      const current = path.at(ms)
      for (const [axis,key] of Object.entries(projected)) {
        if (current[key] !== offset[key] && !order.includes(key)) order.push(key)
        if (!wanted.includes(axis)) assert.equal(current[key], offset[key])
      }
    }
    assert.deepEqual(order, wanted.map(axis => projected[axis]))
    assert.deepEqual(path.end, expected)
  }
})

test('selected right-only home does not split a linked visual bridge', () => {
  const start = {...offset,right:offset.left}
  const right = travel(start,'home',true,true,['rightZ'])
  assert.equal(right.duration,0)
  assert.deepEqual(right.end,start)
  const left = travel(start,'home',true,true,['leftZ'])
  for (let t=0; t<=left.duration; t+=5) assert.equal(left.at(t).left,left.at(t).right)
  assert.deepEqual(left.end,{...start,left:0,right:0})
})
