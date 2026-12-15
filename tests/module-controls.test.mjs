import { test } from 'node:test'
import assert from 'node:assert/strict'
import { modulePage } from '../src/flex/display/moduleControls.ts'

function panel() {
  const toggles = []
  const rows = [
    { id: 's2', slot: 'D1', part: 'shaker', open: false, busy: false },
    { id: 'tc', slot: 'B1', part: 'cycler', open: true, busy: false },
    { id: 's1', slot: 'C1', part: 'shaker', open: true, busy: false },
    { id: 'ab', slot: 'A3', part: 'reader', open: false, busy: false },
    { id: 'mb', slot: 'D2', part: 'magnetic', open: false, busy: false },
  ]
  const actions = { rows: () => rows, toggle: (id) => toggles.push(id) }
  return { rows, toggles, page: (i = 0, zh = false) => modulePage(actions, i, zh) }
}

test('module controls only show installed, supported modules and target the actual instance', () => {
  const { page, rows, toggles } = panel()
  const first = page()
  assert.equal(first.pages, 2)
  assert.deepEqual(
    first.rows.map((r) => r.slot),
    ['A3', 'B1', 'C1'],
  )
  assert.deepEqual(
    first.rows.map((r) => r.action),
    ['Open lid', 'Close lid', 'Close latch'],
  )
  first.rows[2].run()
  const next = page(1, true)
  assert.equal(next.rows[0].action, '打开锁扣')
  next.rows[0].run()
  assert.deepEqual(toggles, ['s1', 's2'])
  assert.equal(rows[0].slot, 'D1')
  rows.shift()
  assert.equal(page(1).page, 0)
  rows.splice(0, 3)
  assert.equal(page(), undefined)
})

test('a pending operation prevents duplicate touches even on a different page', () => {
  const { page, rows, toggles } = panel()
  const before = page()
  rows[0].busy = true
  before.rows[0].run()
  assert.deepEqual(toggles, [])
  assert.ok(page().rows.every((r) => !r.run))
  assert.equal(page(1).rows[0].action, 'Moving…')
  rows[0].busy = false
  rows[0].open = true
  assert.equal(page(1, true).rows[0].state, '锁扣已打开')
  assert.equal(page(1).rows[0].action, 'Close latch')
})

test('stale controls cannot toggle a replaced, moved or already switched device', () => {
  const { page, rows, toggles } = panel()
  const before = page()
  rows[1].id = 'other'
  rows[2].slot = 'C3'
  rows[3].open = true
  for (const row of before.rows) row.run()
  assert.deepEqual(toggles, [])
})

test('missing gripper disables the reader and an unconfirmed latch never reports closed', () => {
  const { page, rows, toggles } = panel()
  const old = page()
  rows[3].disabled = true
  old.rows[0].run()
  assert.equal(page().rows[0].action, 'Gripper required')
  assert.equal(page(0, true).rows[0].action, '需要夹爪')
  assert.equal(page().rows[0].run, undefined)
  rows[3].occupied = true
  rows[3].open = true
  assert.equal(page().rows[0].action, 'Remove plate first')
  assert.equal(page(0, true).rows[0].action, '请先移走孔板')
  rows[0].unknown = true
  assert.equal(page(1, true).rows[0].state, '锁扣状态未确认')
  assert.equal(page(1).rows[0].state, 'Latch status unknown')
  page(1).rows[0].run()
  assert.deepEqual(toggles, ['s2'])
})
