import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProtocolPage } from '../src/flex/display/protocolPage.ts'

// Exercise the same hit rectangles as the 1024 x 600 glass. No DOM or renderer required.
globalThis.Path2D ??= class {}
function fixture(zh = false, release) {
  const view = {
    id: 'demo',
    title: 'A long protocol title with labels that need to wrap in a narrow space',
    description: 'Demo',
    author: 'Opentrons',
    api: '2.21',
    pinned: false,
    params: [
      {
        key: 'kind',
        name: 'Kind',
        description: '',
        options: [
          { label: 'One', value: 'one' },
          { label: 'Two', value: 'two' },
        ],
        value: 'one',
        default: 'one',
      },
      { key: 'count', name: 'Count', description: '', min: 1, max: 3, value: 1, default: 1 },
      ...Array.from({ length: 9 }, (_, i) => ({
        key: 'flag' + i,
        name: 'Flag ' + i,
        description: '',
        value: false,
        default: false,
      })),
    ],
    rows: [{ slot: 'A1', part: 'shaker', label: 'Heater-Shaker', actual: '', match: false, kind: 'module' }],
    liquids: [],
    strategy: 'simulate',
    supported: true,
    ready: false,
    busy: false,
    doorOpen: false,
    canUndo: false,
    message: '',
    phase: 'idle',
    runId: '',
    steps: Array.from({ length: 17 }, (_, i) => ({ key: 'id-' + i, label: 'Step ' + i })),
    index: 0,
    elapsedMs: 0,
    history: [],
    hasTips: false,
  }
  let labels = [],
    hits = [],
    actions = [],
    home = false
  const ctx = new Proxy(
    {
      measureText: (s) => ({ width: s.length * 13 }),
      fillText: (s) => labels.push(s),
    },
    { get: (target, key) => target[key] ?? (() => {}) },
  )
  const page = createProtocolPage(
    ctx,
    () => {},
    () => {
      home = true
    },
  )
  const controls = {
    read: () => view,
    act: (a) => {
      actions.push(a.type)
      switch (a.type) {
        case 'reset':
          for (const p of view.params) p.value = p.default
          break
        case 'pin':
          view.pinned = !view.pinned
          break
        case 'set':
          view.params.find((p) => p.key === a.key).value = a.value
          break
        case 'analyze':
          view.phase = 'analyzing'
          break
        case 'apply':
          view.ready = true
          view.rows[0].match = true
          view.canUndo = true
          break
        case 'undo':
          view.ready = false
          view.rows[0].match = false
          view.canUndo = false
          break
        case 'play':
          view.runId = 'delivery'
          view.phase = 'running'
          break
        case 'resume':
          view.phase = 'running'
          break
        case 'pause':
          view.phase = 'paused'
          break
        case 'stop':
          view.phase = 'stopping'
          break
        case 'clearTips':
          if (release) return release(view)
          view.hasTips = false
          break
        case 'again':
        case 'exitSetup':
        case 'dashboard':
          view.phase = 'idle'
          break
      }
    },
  }
  function paint(changes = {}) {
    Object.assign(view, changes)
    labels = []
    hits = page.paint(controls, zh, () => {})
    for (const h of hits) assert.ok(h.y >= 0 && h.y + h.h <= 600 && h.w > 0)
  }
  const hit = (x, y) => hits.find((h) => h.x <= x && h.x + h.w > x && h.y <= y && h.y + h.h > y)
  function tap(x, y, kind = 'run') {
    const fn = hit(x, y)?.[kind]
    assert.ok(fn, 'missing ' + kind + ' at ' + x + ',' + y + ' on ' + page.key)
    fn()
    paint()
  }
  paint()
  return {
    page,
    tap,
    hit,
    paint,
    view,
    actions,
    get home() {
      return home
    },
    has: (s) => labels.some((label) => label.includes(s)),
  }
}

test('catalog has distinct long press, read-only, editable and pinned states', () => {
  const { page, tap, view, actions, hit, has, paint } = fixture()
  tap(360, 250, 'hold')
  assert.ok(has('Pin protocol'))
  tap(456, 308)
  assert.equal(view.pinned, true)
  tap(110, 220)
  assert.ok(has('Start setup'))
  tap(270, 194)
  assert.ok(has('Default value'))
  const key = page.key
  assert.equal(page.scroll(500), true)
  paint()
  assert.equal(page.key, key)
  for (let i = 0; i < 4; i++) {
    assert.ok(page.swipe(-114))
    paint()
  }
  assert.equal(page.swipe(-114), false)
  assert.equal(actions.length, 1)
  tap(891, 82)
  tap(460, 164)
  tap(460, 259)
  assert.equal(view.params[0].value, 'two')
  tap(425, 248)
  tap(584, 493)
  assert.equal(hit(870, 65), undefined)
  tap(583, 258)
  assert.equal(hit(870, 65), undefined)
  tap(584, 493)
  tap(715, 152)
  tap(870, 65)
  assert.equal(view.params[1].value, 2)
  tap(809, 356)
  assert.equal(view.params[2].value, true)
  tap(41, 62)
  tap(680, 500)
  assert.ok(view.params.every((r) => r.value === r.default))
  assert.ok(has('Start setup'))
})

test('unsupported branch cannot start, defaults can be restored, exit is explicit', () => {
  const { tap, actions, paint, has, hit } = fixture()
  tap(360, 250)
  tap(891, 82)
  tap(423, 362)
  paint({ supported: false, message: 'Unsupported demo variant' })
  tap(880, 62)
  assert.ok(has('Unsupported'))
  assert.deepEqual(actions, ['set'])
  tap(650, 500)
  tap(618, 62)
  tap(680, 500)
  assert.deepEqual(actions, ['set', 'reset'])
  paint({ supported: true, message: '' })
  tap(880, 62)
  assert.ok(has('Analyzing'))
  assert.equal(hit(880, 62), undefined)
  paint({ phase: 'setup', strategy: 'verify' })
  tap(650, 65)
  assert.equal(actions.at(-1), 'check')
  assert.equal(hit(934, 82), undefined)
  tap(818, 82)
  tap(340, 500)
  assert.equal(actions.at(-1), 'check')
  tap(818, 82)
  tap(680, 500)
  assert.equal(actions.at(-1), 'exitSetup')
  assert.ok(has('Start setup'))
})

test('checklist consent expires when hardware changes, door and incomplete checks gate Play', () => {
  const { page, tap, paint, actions, view, hit, has } = fixture()
  tap(360, 250)
  tap(891, 82)
  tap(880, 62)
  paint({ phase: 'setup' })
  tap(650, 65)
  view.rows[0].actual = 'different'
  paint()
  assert.equal(has('Apply simulated setup?'), false)
  assert.equal(actions.includes('apply'), false)
  tap(650, 65)
  tap(680, 500)
  tap(650, 65)
  assert.equal(actions.at(-1), 'undo')
  tap(650, 65)
  tap(680, 500)
  paint({ doorOpen: true })
  tap(934, 82)
  assert.ok(has('Door open'))
  tap(680, 500)
  paint({ doorOpen: false })
  tap(934, 82)
  tap(680, 500)
  assert.ok(has('Confirm Heater'))
  assert.equal(actions.at(-1), 'apply')
  tap(680, 500)
  assert.equal(actions.at(-1), 'play')
  const key = page.key
  paint({ elapsedMs: 4000, index: 2 })
  assert.equal(page.key, key)
  assert.ok(has('00:00:04'))
})

test('run controls keep cancellation paused, list follows index, waiting is not user pause', () => {
  const { page, tap, paint, actions, has, hit } = fixture()
  paint({ phase: 'running', index: 3 })
  assert.ok(page.swipe(-80))
  paint()
  assert.ok(has('Step 3') && !has('Step 2'))
  assert.ok(page.scroll(90))
  paint()
  assert.ok(page.swipe(-80))
  paint()
  assert.ok(has('No images'))
  tap(818, 82)
  assert.deepEqual(actions, ['pause'])
  assert.equal(page.swipe(80), false)
  tap(30, 30)
  assert.ok(has('Paused'))
  tap(934, 82)
  assert.deepEqual(actions, ['pause', 'resume'])
  paint({ phase: 'waiting', message: 'Wait for review' })
  tap(464, 536)
  assert.ok(has('Wait for review'))
  tap(400, 276)
  tap(340, 500)
  assert.deepEqual(actions, ['pause', 'resume'])
  tap(624, 276)
  tap(400, 276)
  tap(680, 500)
  assert.deepEqual(actions.slice(-3), ['resume', 'pause', 'stop'])
  assert.equal(hit(680, 500), undefined)
  assert.ok(has('Canceling'))
})

test('terminal results are bound to the active run and navigation clears tip residue first', () => {
  for (const result of ['failed', 'stopped', 'completed']) {
    const f = fixture()
    const record = {
      runId: 'A',
      result,
      title: 'Run A',
      elapsedMs: 2345,
      startedAt: 0,
      endedAt: 2345,
      completed: 1,
      total: 17,
      error: 'Failure A',
    }
    f.paint({ phase: 'running', runId: 'A' })
    f.tap(400, 276)
    f.paint({ phase: result, history: [{ ...record, runId: 'B', title: 'Run B' }, record], hasTips: true })
    f.tap(680, 500)
    assert.ok(f.has('Run A') && !f.has('Run B'))
    assert.ok(!f.actions.includes('stop'))
    if (result === 'failed') {
      f.tap(780, 450)
      assert.ok(f.has('Failure A'))
      f.tap(680, 500)
    }
    f.tap(result === 'stopped' ? 120 : 580, 450)
    f.tap(680, 500)
    assert.deepEqual(f.actions.slice(-2), ['clearTips', result === 'stopped' ? 'dashboard' : 'again'])
    assert.equal(f.home, result === 'stopped')
  }
})

test('recent parameterized run opens details and a no-parameters protocol skips editor', () => {
  const { page, paint, has, tap, actions } = fixture(true)
  page.openRecord({ runId: 'last' })
  paint({ params: [] })
  assert.ok(has('开始准备'))
  page.swipe(-60)
  paint()
  assert.ok(has('位置'))
  tap(891, 82)
  assert.deepEqual(actions, ['analyze'])
})

test('a delayed release can only close its own summary', async () => {
  for (const stale of [true, false]) {
    let finish
    const f = fixture(false, (view) => {
      view.busy = true
      return new Promise((resolve) => {
        finish = () => {
          view.busy = false
          view.hasTips = false
          resolve()
        }
      })
    })
    f.paint({ phase: 'completed', runId: 'original', hasTips: true })
    f.tap(480, 280)
    f.tap(120, 450)
    f.tap(680, 500)
    assert.deepEqual(f.actions, ['clearTips'])
    if (stale) f.page.close()
    finish()
    await Promise.resolve()
    assert.equal(f.home, !stale)
    assert.equal(f.actions.includes('dashboard'), !stale)
  }
})
