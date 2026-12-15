import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRunSetupPage } from '../src/flex/display/runSetupPage.ts'

function setup(overrides = {}) {
  const view = {
    profiles: Array.from({ length: 5 }, (_, i) => ({ id: String(i), title: 'Target ' + i })),
    selected: '0',
    strategy: 'verify',
    rows: Array.from({ length: 6 }, (_, i) => ({
      slot: 'Slot ' + i,
      actual: 'Empty',
      required: 'Module',
      match: false,
    })),
    ready: false,
    busy: false,
    canUndo: false,
    message: '',
    ...overrides,
  }
  const calls = []
  const controls = {
    read: () => view,
    select: (id) => {
      view.selected = id
    },
    choose: (strategy) => {
      view.strategy = strategy
    },
    verify: () => calls.push('verify'),
    apply: () => {
      calls.push('apply')
      view.busy = true
    },
    undo: () => {
      calls.push('undo')
      view.canUndo = false
    },
  }
  const hits = []
  const labels = []
  const page = createRunSetupPage({
    box(x, y, w, h, fill, radius, run) {
      if (run) hits.push({ x, y, w, h, run })
    },
    label: (text) => labels.push(text),
    clearHits: () => {
      hits.length = 0
    },
  })
  function paint(zh = false) {
    hits.length = labels.length = 0
    page.paint(controls, zh)
  }
  function tap(x, y) {
    hits.find((h) => x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h)?.run()
    paint()
  }
  paint()
  return { view, calls, hits, labels, paint, tap, page }
}

test('comparison pages and target picker are independent of the hardware mutation path', () => {
  const { view, labels, calls, tap, paint } = setup()
  assert.ok(labels.includes('1 / 2'))
  tap(252, 554)
  assert.ok(labels.includes('Slot 5'))
  tap(270, 156)
  tap(270, 156)
  tap(850, 554)
  tap(500, 476)
  assert.equal(view.selected, '4')
  assert.ok(labels.includes('Slot 0'))
  assert.deepEqual(calls, [])
  tap(850, 554)
  assert.deepEqual(calls, ['verify'])
  paint(true)
  assert.ok(labels.includes('仿真运行') && labels.includes('模拟运行'))
  assert.ok(labels.includes('校验配置'))
})

test('one tap replaces hardware, busy locks the controls and ready offers only undo', () => {
  const { view, calls, hits, labels, paint, tap } = setup()
  tap(882, 156)
  tap(850, 554)
  assert.equal(hits.length, 0)
  tap(850, 554)
  assert.deepEqual(calls, ['apply'])
  Object.assign(view, { busy: false, ready: true, canUndo: true, rows: [] })
  paint(true)
  assert.ok(labels.includes('准备就绪'))
  assert.ok(!labels.includes('一键替换'))
  tap(850, 554)
  tap(580, 554)
  tap(580, 554)
  assert.deepEqual(calls, ['apply', 'undo'])
})

test('labware removal requires separate confirmation and cannot survive changes or leaving the page', () => {
  const { view, calls, labels, paint, tap, page } = setup({ confirmRemoval: true, strategy: 'simulate' })
  tap(850, 554)
  tap(850, 554)
  assert.ok(labels.includes('Replace hardware and remove labware?'))
  tap(348, 390)
  tap(676, 390)
  tap(850, 554)
  view.rows[0].actual = 'Changed'
  tap(676, 390)
  tap(850, 554)
  page.close()
  paint()
  tap(676, 390)
  assert.deepEqual(calls, [])
  tap(850, 554)
  tap(676, 390)
  assert.deepEqual(calls, ['apply'])
})

test('stale targets, missing profiles and externally busy hardware cannot be applied', () => {
  const { view, calls, tap } = setup({ strategy: 'simulate' })
  view.busy = true
  tap(850, 554)
  view.busy = false
  tap(850, 554)
  view.profiles = []
  tap(850, 554)
  tap(850, 554)
  assert.deepEqual(calls, [])
})

test('verification is read-only and an unavailable comparison has no submit action', () => {
  const { tap, labels, calls } = setup({ canUndo: true, rows: [], message: 'Setup unavailable' })
  assert.ok(!labels.includes('Undo'))
  assert.ok(labels.includes('Setup unavailable'))
  tap(580, 554)
  tap(850, 554)
  tap(882, 156)
  tap(850, 554)
  assert.deepEqual(calls, [])
})

test('hardware matches can be confirmed explicitly without starting a session', () => {
  const { labels, calls, view, paint, tap } = setup({
    scope: 'dependencies',
    matched: true,
    ready: false,
    rows: [],
  })
  assert.ok(labels.includes('Confirm setup'))
  assert.ok(!labels.includes('Ready'))
  tap(850, 554)
  assert.deepEqual(calls, ['verify'])
  view.ready = true
  paint(true)
  assert.ok(labels.includes('准备就绪'))
  assert.ok(!labels.includes('确认准备'))
  tap(850, 554)
  assert.deepEqual(calls, ['verify'])
})

test('pending and failed analyses are blocked even for an empty incoming layout', () => {
  const { view, labels, paint, tap, calls } = setup({ scope: 'dependencies', analysis: 'pending', rows: [] })
  assert.ok(labels.includes('Analyzing'))
  tap(850, 554)
  tap(882, 156)
  tap(850, 554)
  view.analysis = 'failed'
  paint(true)
  assert.ok(labels.includes('分析失败'))
  tap(850, 554)
  assert.deepEqual(calls, [])
})

test('a new target with identical labels invalidates the old removal confirmation', () => {
  const { view, tap, calls } = setup({ revision: 1, strategy: 'simulate', confirmRemoval: true })
  tap(850, 554)
  view.revision = 2
  tap(676, 390)
  assert.deepEqual(calls, [])
})
