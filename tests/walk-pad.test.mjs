import assert from 'node:assert/strict'
import test from 'node:test'
import { createWalkPad, walkPadLayout } from '../src/ui/walkPad.ts'

const width = 390
const height = 844
const { x, y, radius } = walkPadLayout(width, height)
const idle = { id: undefined, x: 0, y: 0, dx: 0, dy: 0 }
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' vs ' + b)

test('walk pad stays in the lower left, clear of the toolbar and gesture edges', () => {
  for (const [w, h] of [
    [390, 844],
    [844, 390],
    [320, 568],
    [568, 320],
    [768, 1024],
    [1024, 768],
  ]) {
    const { x, y, radius } = walkPadLayout(w, h)
    assert.ok(radius >= 40 && radius <= 48)
    assert.ok(x - radius >= 20 && x + radius < w / 2)
    assert.ok(y - radius > h / 2 && y + radius <= h - 24)
  }
})

test('walk pad owns one finger, including pointer zero, until release or cancellation', () => {
  const pad = createWalkPad()
  assert.equal(pad.start(1, x + radius, y + radius, width, height), false)
  assert.equal(pad.start(0, x, y - radius, width, height), true)
  assert.equal(pad.start(1, x, y, width, height), false)
  assert.equal(pad.move(1, x, y + radius), false)
  assert.equal(pad.end(1), false)
  assert.deepEqual(pad.state, { id: 0, x: 0, y: -1, dx: 0, dy: -1 })
  assert.equal(pad.end(0), true)
  assert.deepEqual(pad.state, idle)
  assert.equal(pad.start(2, x + radius, y, width, height), true)
  assert.equal(pad.state.dx, 1)
  pad.reset()
  assert.equal(pad.move(2, x, y), false)
  assert.equal(pad.end(2), false)
  assert.deepEqual(pad.state, idle)
})

test('thumb follows small adjustments while walking ramps from rest to full speed', () => {
  const pad = createWalkPad()
  pad.start(8, x, y, width, height)
  assert.deepEqual(pad.state, { ...idle, id: 8 })
  pad.move(8, x, y + 5)
  assert.equal(pad.state.dy, 0)
  assert.ok(pad.state.y > 0)
  pad.move(8, x, y + 27)
  near(pad.state.dy, 0.5)
  pad.move(8, x - 180, y)
  assert.equal(pad.state.dx, -1)
  pad.move(8, x, y)
  assert.deepEqual(pad.state, { ...idle, id: 8 })
})

test('diagonal movement has the same speed cap and heading even outside the pad', () => {
  const pad = createWalkPad()
  pad.start(3, x, y, width, height)
  for (let i = 0; i < 32; i++) {
    const u = Math.cos((Math.PI * i) / 16)
    const v = Math.sin((Math.PI * i) / 16)
    for (const r of [27, 48, 350]) {
      pad.move(3, x + u * r, y + v * r)
      const thumb = pad.state
      near(thumb.x, u * Math.min(1, r / radius))
      near(thumb.y, v * Math.min(1, r / radius))
      near(thumb.dx, u * (r === 27 ? 0.5 : 1))
      near(thumb.dy, v * (r === 27 ? 0.5 : 1))
    }
  }
})
