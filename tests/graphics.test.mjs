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
test('fixed high and low target stable display grids', () => {
  const g = init()
  const e = g.getEffectiveSettings()
  assert.deepEqual([e.width, e.height, e.msaa, e.fxaa, e.shadow], [1728, 1080, 4, true, 2048])
  g.setPreset('low')
  const low = g.getEffectiveSettings()
  assert.deepEqual([low.width, low.height, low.pixelRatio, low.msaa], [1280, 800, 1, 0])
  g.setPreset('ultra')
  g.resize({ width: 3840, height: 2160, dpr: 2 })
  const ultra = g.getEffectiveSettings()
  assert.ok(ultra.width * ultra.height <= 4608000)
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
  assert.equal(init('web', data).getSettings().preset, 'high')
})
test('scene visibility stays independent through named and custom quality changes', () => {
  for (const profile of ['developer', 'web', 'desktop']) {
    const g = init(profile)
    assert.equal(g.getEffectiveSettings().peripherals, true)
    g.set('peripherals', false)
    assert.equal(g.getSettings().preset, 'high')
    for (let n = 0; n < 30; n++) g.sample(46)
    assert.equal(g.getEffectiveSettings().preset, 'high')
    assert.equal(g.getEffectiveSettings().peripherals, false)
    for (const preset of ['low', 'balanced', 'ultra', 'high']) {
      g.setPreset(preset)
      assert.equal(g.getSettings().peripherals, false)
      assert.equal(g.getEffectiveSettings().peripherals, false)
    }
    if (g.platform.advanced) {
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
  web.set('msaa', 8)
  assert.equal(web.getEffectiveSettings().msaa, 8)
  web.set('fps', 30)
  g.set('exposure', 110)
  web.prefs.importJSON(g.prefs.exportJSON())
  assert.equal(web.getEffectiveSettings().exposure, 100)
  g.set('msaa', 2)
  web.prefs.importJSON(g.prefs.exportJSON())
  assert.equal(web.getEffectiveSettings().msaa, 2)
  const embedded = init('managed')
  assert.equal(embedded.platform.panel, false)
  assert.throws(() => embedded.setPreset('low'))
  assert.equal(embedded.prefs.save(), false)
  const pc = init('desktop')
  assert.throws(() => pc.set('grain', 0))
  pc.set('msaa', 8)
  assert.equal(pc.getEffectiveSettings().msaa, 8)
})
test('low FPS advises once, never changes quality and ignores idle or transient load', () => {
  const g = init('web')
  const initial = g.getEffectiveSettings()
  const push = (n,ms) => Array.from({length:n},()=>g.sample(ms)).filter(Boolean).length
  assert.equal(initial.fps,60)
  g.setInstalling(true)
  assert.equal(push(90,100),0)
  g.setInstalling(false)
  assert.equal(push(180,1000/30),0)
  assert.equal(push(10,100),0)
  g.sample(1000)
  assert.equal(push(34,100),0)
  assert.equal(push(300,100),1)
  assert.deepEqual(g.getEffectiveSettings(),initial)
  for(const preset of ['low','balanced','high','ultra']){
    g.setPreset(preset)
    const before = g.getEffectiveSettings()
    assert.equal(push(500,100),0)
    assert.deepEqual(g.getEffectiveSettings(),before)
  }
})
test('v1 auto preferences open as High without discarding independent choices', () => {
  const legacy = {...defaults,preset:'auto',fps:30,peripherals:false}
  assert.deepEqual(decode(JSON.stringify({format:'flex-graphics/1',settings:legacy})),{...legacy,preset:'high'})
})
test('ultra never loses resolution against high, even when limited by the sample budget', () => {
  for (const limited of [false,true]) for(const dpr of [1,1.5,2,3]) for(const width of [960,1920,2560,3840]){
    const g = init('web',store(),{...caps,limited})
    g.resize({width,height:width*9/16,dpr})
    let pixels=0
    for(const tier of ['low','balanced','high','ultra']){
      g.setPreset(tier)
      const e=g.getEffectiveSettings()
      assert.ok(e.width*e.height>=pixels)
      pixels=e.width*e.height
      if(e.msaa===8)assert.ok(pixels<=3550000)
    }
  }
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
    'high',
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
