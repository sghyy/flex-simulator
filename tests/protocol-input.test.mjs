import assert from 'node:assert/strict'
import test from 'node:test'
import { glassGesture, glassHoldMs } from '../src/ui/glassGesture.ts'

function contact(canHold = true) {
  let active = true
  const events = []
  const gesture = glassGesture({
    x: 100,
    y: 140,
    width: 512,
    height: 300,
    canHold,
    current: () => active,
    tap: (held) => events.push(held ? 'hold' : 'tap'),
    swipe: (dx) => events.push(['horizontal', dx]),
    scroll: (dy) => events.push(['vertical', dy]),
  })
  return {
    ...gesture,
    events,
    navigate() {
      active = false
    },
  }
}
test('small contact jitter does not double-tap and an aborted touch cannot fire', () => {
  const a = contact()
  a.move(102, 140)
  a.finish(103, 141)
  a.finish(103, 141)
  assert.deepEqual(a.events, ['tap'])
  const b = contact()
  b.cancel()
  b.finish(100, 140)
  assert.deepEqual(b.events, [])
})
test('an LCD drag locks to one axis and keeps the projected scroll distance', () => {
  const a = contact()
  a.move(100, 120)
  a.move(250, 114)
  a.finish(180, 108)
  assert.deepEqual(a.events, [
    ['vertical', 40],
    ['vertical', 12],
    ['vertical', 12],
  ])
  const b = contact()
  b.move(76, 141)
  b.finish(45, 234)
  assert.deepEqual(b.events, [['horizontal', -110]])
  const c = contact()
  c.finish(117, 140)
  assert.deepEqual(c.events, [], 'a small drag is neither swipe nor short tap')
})
test('one-second hold consumes release and is disabled after movement or a page change', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const a = contact(),
    b = contact(),
    c = contact(),
    d = contact(false)
  t.mock.timers.tick(glassHoldMs - 1)
  assert.deepEqual(a.events, [])
  b.move(92, 140)
  c.navigate()
  t.mock.timers.tick(1)
  assert.deepEqual(a.events, ['hold'])
  for (const gesture of [a, b, c, d]) gesture.finish(100, 140)
  assert.deepEqual(a.events, ['hold'])
  assert.deepEqual(b.events, [])
  assert.deepEqual(c.events, [])
  assert.deepEqual(d.events, ['tap'])
})
test('new page or run suppresses a stale drag and a pending release', () => {
  for (const gesture of [contact(), contact(false)]) {
    gesture.navigate()
    gesture.move(98, 100)
    gesture.finish(151, 86)
    assert.deepEqual(gesture.events, [])
  }
})
