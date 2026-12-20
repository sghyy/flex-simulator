import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { phonePose } from '../src/world/phonePose.ts'

const look = p => new Vector3(0, 0, -1).applyQuaternion(p.orientation)
const up = p => new Vector3(0, 1, 0).applyQuaternion(p.orientation)
const close = (actual, expected) =>
  assert.ok(actual.distanceTo(new Vector3(...expected)) < 1e-8, `${actual.toArray()} expected ${expected}`)

test('turning the handset between portrait and either landscape keeps the same world heading', () => {
  const p = phonePose()
  p.push(0, 90, 0, 0)
  const orientation = p.orientation
  for (const sample of [[90, 0, -90, 90], [270, 0, 90, 270], [270, 0, 90, -90], [0, 90, 0, 0]]) {
    p.push(...sample)
    assert.equal(orientation, p.orientation)
    close(look(p), [0, 0, -1])
    close(up(p), [0, 1, 0])
  }
  p.push(180, 0, -90, 90)
  close(look(p), [-1, 0, 0])
  p.push(0, 0, -90, 90)
  close(look(p), [1, 0, 0])
})

test('a full turn crosses north continuously from an arbitrary initial heading', () => {
  const p = phonePose()
  const previous = p.orientation.clone()
  for (let degrees = 0; degrees <= 360; degrees++) {
    p.push((345 + degrees) % 360, 0, -90, 90)
    const angle = degrees * Math.PI / 180
    close(look(p), [-Math.sin(angle), 0, -Math.cos(angle)])
    assert.ok(previous.dot(p.orientation) > 0.9999)
    previous.copy(p.orientation)
  }
})

test('initial calibration and recentering preserve gravity, including pitch and roll', () => {
  const p = phonePose()
  p.push(45, 0, -60, 90)
  close(look(p), [0, -0.5, -Math.sqrt(0.75)])
  // Looking up through level crosses the gamma limit in landscape.
  p.push(225, -180, 60, 90)
  close(look(p), [0, 0.5, -Math.sqrt(0.75)])
  p.push(45, 30, -90, 90)
  close(up(p), [0.5, Math.sqrt(0.75), 0])
  p.push(135, 30, -60, 90)
  const before = look(p)
  const top = up(p)
  assert.ok(Math.abs(before.x) > 0.8)
  p.recenter()
  close(look(p), [0, before.y, -Math.hypot(before.x, before.z)])
  assert.ok(Math.abs(up(p).y - top.y) < 1e-8)
})

test('vertical calibration uses screen right and subsequent pitch does not flip heading', () => {
  const p = phonePose()
  p.recenter()
  p.push(35, 0, 0, 0)
  close(look(p), [0, -1, 0])
  close(up(p), [0, 0, -1])
  p.push(35, 90, 0, 0)
  close(look(p), [0, 0, -1])
  p.push(125, -180, 0, 0)
  p.recenter()
  close(look(p), [0, 1, 0])
  close(up(p), [0, 0, 1])
  p.push(125, 90, 0, 0)
  close(look(p), [0, 0, -1])
})

test('incomplete sensor samples neither set the initial reference nor corrupt a good pose', () => {
  const p = phonePose()
  p.push(null, 90, 0, 0)
  p.push(10, NaN, 0, 0)
  p.push(64, 90, 0, 0)
  close(look(p), [0, 0, -1])
  p.push(154, 90, 0, 0)
  p.push(100, 90, Infinity, 0)
  p.push(100, 90, 0, undefined)
  close(look(p), [-1, 0, 0])
})
