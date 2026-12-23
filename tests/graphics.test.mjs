import { setLocale } from '../src/i18n.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPreferences } from '../src/settings.ts'
import {
  initialTier,
  decode,
  defaults,
  policy,
  presets,
  resolveSettings,
} from '../src/graphics/settings.ts'
import { frameGate } from '../src/graphics/timing.ts'
import { makeGraphicsPanel } from '../src/ui/graphicsPanel.ts'

const view = { width: 1280, height: 800, dpr: 1 }
const caps = {
  hdr: true,
  maxSize: 8192,
  maxAnisotropy: 16,
  samples: [2, 4, 8],
  nativeSamples: 4,
  limited: false,
}
function store() {
  const values = new Map()
  return { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }
}
function init(profile = 'developer', data = store(), hw = caps, apply = () => {}) {
  const prefs = createPreferences(
    profile,
    hw,
    view,
    apply,
    () => {},
    'zh-CN',
    () => data,
  )
  return { ...prefs.graphics, prefs }
}
test('auto starts at previous high quality and separates the scene pixel grid from the HUD', () => {
  const g = init()
  const e = g.getEffectiveSettings()
  assert.deepEqual([e.width, e.height, e.msaa, e.fxaa, e.shadow], [1728, 1080, 4, true, 2048])
  g.setPreset('low')
  const low = g.getEffectiveSettings()
  assert.deepEqual([low.width, low.height, low.pixelRatio, low.msaa], [960, 600, 1, 0])
  g.setPreset('ultra')
  g.resize({ width: 3840, height: 2160, dpr: 2 })
  const ultra = g.getEffectiveSettings()
  assert.ok(ultra.width * ultra.height <= 3550000)
  assert.equal(g.getSettings().scale, 200)
})
test('preferences survive downgrades, explicit saves, new device and export/import', () => {
  const data = store(),
    g = init('developer', data, { ...caps, samples: [2], maxAnisotropy: 4 })
  g.set('msaa', 8)
  g.set('anisotropy', 16)
  g.set('fps', 60)
  assert.equal(g.getSettings().msaa, 8)
  assert.equal(g.getEffectiveSettings().msaa, 2)
  assert.equal(g.getEffectiveSettings().anisotropy, 4)
  assert.equal(g.getSettings().preset, 'custom')
  assert.equal(g.prefs.save(), true)
  const copy = init('developer', data)
  assert.equal(copy.getEffectiveSettings().msaa, 8)
  const exported = g.prefs.exportJSON()
  g.prefs.reset()
  assert.deepEqual(g.getSettings(), defaults)
  assert.ok(g.prefs.load())
  assert.deepEqual(g.getSettings(), copy.getSettings())
  g.prefs.reset()
  g.prefs.importJSON(exported)
  assert.deepEqual(g.getSettings(), copy.getSettings())
  assert.equal(init('web', data).getSettings().preset, 'auto')
})
test('scene visibility stays independent through manual, automatic and custom quality changes', () => {
  for (const profile of ['developer', 'web', 'desktop']) {
    const g = init(profile)
    assert.equal(g.getEffectiveSettings().peripherals, true)
    g.set('peripherals', false)
    assert.equal(g.getSettings().preset, 'auto')
    for (let n = 0; n < 30; n++) g.sample(46)
    assert.equal(g.getEffectiveSettings().preset, 'balanced')
    assert.equal(g.getEffectiveSettings().peripherals, false)
    for (const preset of ['low', 'high', 'ultra', 'auto']) {
      g.setPreset(preset)
      assert.equal(g.getSettings().peripherals, false)
      assert.equal(g.getEffectiveSettings().peripherals, false)
    }
    if (profile !== 'web') {
      g.set('fxaa', false)
      assert.equal(g.getSettings().preset, 'custom')
      assert.equal(g.getEffectiveSettings().peripherals, false)
    }
    g.resize(view, { ...caps, hdr: false, samples: [] })
    assert.equal(g.getEffectiveSettings().peripherals, false)
    assert.throws(() => g.set('peripherals', 1))
  }
  assert.throws(() => init('managed').set('peripherals', false))
})
test('lab enforces its physical wiring without replacing the saved showroom preference', () => {
  for (const profile of ['developer', 'web', 'desktop']) {
    const storage = store()
    const draws = []
    const g = init(profile, storage, caps, (e) => draws.push(e.peripherals))
    g.set('peripherals', false)
    const saved = g.prefs.exportJSON()
    g.setLaboratory(true)
    function checkLab() {
      assert.ok(g.isLaboratory())
      assert.equal(g.getEffectiveSettings().dof, false)
      assert.equal(g.getEffectiveSettings().peripherals, true)
      assert.equal(g.getSettings().peripherals, false)
      assert.equal(draws.at(-1), true)
    }
    checkLab()
    assert.equal(g.prefs.exportJSON(), saved)
    for (let n = 0; n < 30; n++) g.sample(46)
    checkLab()
    g.setPreset('low')
    checkLab()
    g.resize(view, { ...caps, hdr: false, samples: [] })
    checkLab()
    g.prefs.importJSON(saved)
    checkLab()
    assert.equal(g.prefs.save(), true)
    assert.equal(init(profile, storage).getEffectiveSettings().peripherals, false)
    g.setLaboratory(false)
    assert.equal(draws.at(-1), false)
    assert.equal(g.getEffectiveSettings().peripherals, false)
    assert.equal(g.prefs.exportJSON(), saved)
  }
})
test('advanced and standard graphics panels expose scene controls only in the showroom', () => {
  setLocale('zh-CN')
  for (const profile of ['developer', 'web', 'desktop']) {
    const graphics = init(profile)
    const draw = makeGraphicsPanel(graphics)
    const advanced = graphics.platform.advanced
    function panel() {
      const controls = new Map()
      const labels = []
      draw(
        {
          left: 0,
          right: 356,
          w: 356,
          text: (label) => labels.push(label),
          add: (name, x, y, w, h, action) => controls.set(name, action),
          box() {},
          chip() {},
          run: (action) => action(),
        },
        0,
        () => {},
      )
      return { labels, controls }
    }
    function openShowroom() {
      if (advanced) panel().controls.get('图形 · 场景细节')()
      const { labels, controls } = panel()
      assert.ok(labels.includes('场景细节'))
      assert.ok(controls.has('外接配件与线缆'))
      return controls
    }
    openShowroom().get('外接配件与线缆')()
    assert.equal(graphics.getEffectiveSettings().peripherals, false)
    graphics.setLaboratory(true)
    const { labels, controls } = panel()
    assert.ok(labels.includes(advanced ? '渲染比例' : '当前画质'))
    assert.ok(!labels.includes('场景细节'))
    assert.ok(!labels.includes('外接配件与线缆'))
    assert.ok(!controls.has('图形 · 场景细节'))
    assert.ok(!controls.has('外接配件与线缆'))
    graphics.setLaboratory(false)
    assert.equal(graphics.getEffectiveSettings().peripherals, false)
    openShowroom().get('外接配件与线缆')()
    assert.equal(graphics.getEffectiveSettings().peripherals, true)
  }
})
test('rejected JSON, fields, storage failures and application failures leave the current choice intact', () => {
  const g = init('developer', store(), caps, (q) => {
    if (q.exposure === 80) throw new Error('failed')
  })
  const s = g.getSettings()
  for (const text of [
    'null',
    '{',
    '[]',
    ' '.repeat(8193),
    JSON.stringify({ format: 'flex-static/1', settings: s }),
    ...[
      { msaa: 3 },
      { dof: 2 },
      { more: true },
      { fps: 59 },
      { preset: 'constructor' },
      { scale: '100' },
    ].map((obj) => JSON.stringify({ format: 'flex-graphics/1', settings: { ...s, ...obj } })),
  ]) {
    assert.throws(() => g.prefs.importJSON(text))
    assert.deepEqual(g.getSettings(), s)
  }
  assert.throws(() => g.set('fps', 57))
  assert.throws(() => g.set('exposure', 80))
  assert.deepEqual(g.getSettings(), s)
  const local = createPreferences(
    'developer',
    caps,
    view,
    () => {},
    () => {},
    'zh-CN',
    () => {
      throw new Error('no storage')
    },
  )
  local.graphics.setPreset('low')
  assert.equal(local.save(), false)
  assert.equal(local.load(), false)
  assert.equal(local.graphics.getEffectiveSettings().preset, 'low')
})
test('platform restrictions apply to API, storage and imported data', () => {
  const web = init('web'),
    g = init()
  web.setPreset('low')
  assert.equal(web.getEffectiveSettings().msaa, 0)
  assert.throws(() => web.set('msaa', 8))
  web.set('fps', 30)
  g.set('exposure', 110)
  web.prefs.importJSON(g.prefs.exportJSON())
  assert.equal(web.getEffectiveSettings().exposure, 100)
  g.set('msaa', 2)
  assert.throws(() => web.prefs.importJSON(g.prefs.exportJSON()))
  const embedded = init('managed')
  assert.equal(embedded.platform.panel, false)
  assert.throws(() => embedded.setPreset('low'))
  assert.equal(embedded.prefs.save(), false)
  const pc = init('desktop')
  assert.throws(() => pc.set('grain', 0))
  pc.set('msaa', 8)
  assert.equal(pc.getEffectiveSettings().msaa, 8)
})
test('auto needs persistent motion data to lower or recover a tier and does not edit saved choices', () => {
  const g = init()
  const push = (count, ms) => {
    for (let i = 0; i < count; i++) g.sample(ms)
  }
  push(5, 53)
  push(25, 16)
  assert.equal(g.getEffectiveSettings().preset, 'high')
  push(30, 46)
  assert.equal(g.getEffectiveSettings().preset, 'balanced')
  push(30, 40)
  assert.equal(g.getEffectiveSettings().preset, 'low')
  push(119, 16)
  assert.equal(g.getEffectiveSettings().preset, 'low')
  push(1, 16)
  assert.equal(g.getEffectiveSettings().preset, 'balanced')
  assert.deepEqual(g.getSettings(), defaults)
  g.setPreset('high')
  push(300, 55)
  assert.equal(g.getEffectiveSettings().preset, 'high')
  const slow = init()
  for (let i = 0; i < 30; i++) slow.sample(i < 6 ? 53 : 16)
  assert.equal(slow.getEffectiveSettings().preset, 'balanced')
  const d = init('developer', store(), { ...caps, limited: true })
  assert.equal(d.getEffectiveSettings().preset, 'balanced')
  for (let i = 0; i < 240; i++) d.sample(15)
  assert.equal(d.getEffectiveSettings().preset, 'balanced')
})
test('non-float fallback is honest, and no-sample HDR retains independent postprocessing', () => {
  const low = { ...caps, hdr: false, samples: [] }
  assert.equal(initialTier(low), 'low')
  const s = { ...presets.high, preset: 'high' }
  const e = resolveSettings(s, policy('web'), low, view, 'low')
  assert.deepEqual([e.msaa, e.fxaa, e.ao, e.dof, e.reflection], [0, false, false, false, false])
  const solo = resolveSettings(s, policy('developer'), { ...low, hdr: true }, view, 'balanced')
  assert.deepEqual([solo.msaa, solo.fxaa, solo.ao, solo.dof], [0, true, true, true])
  assert.equal(
    decode(JSON.stringify({ format: 'flex-graphics/1', settings: init().getSettings() })).preset,
    'auto',
  )
})
test('frame limits align to refresh intervals and resume immediately after idle', () => {
  for (const hz of [60, 90, 120, 144])
    for (const limit of [0, 30, 60, 90, 120]) {
      const gate = frameGate()
      let count = 0
      for (let n = 0; n < 2 * hz; n++) if (gate((n * 1000) / hz, limit)) count++
      assert.ok(Math.abs(count - 2 * Math.min(hz, limit || hz)) <= 1, [hz, limit, count].join('/'))
      assert.ok(gate(5000, limit))
      assert.ok(gate(5001, 0))
    }
})
