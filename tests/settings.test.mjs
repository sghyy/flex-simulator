import test from 'node:test'
import assert from 'node:assert/strict'
import { createPreferences, scenes } from '../src/settings.ts'
import { defaults } from '../src/graphics/settings.ts'

const caps = {
  hdr: true,
  samples: [2, 4, 8],
  maxSize: 8192,
  nativeSamples: 4,
  maxAnisotropy: 16,
  limited: false,
}
const view = { width: 1280, height: 800, dpr: 1 }
const storage = () => {
  const data = new Map()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
}
function prefs(
  store = storage(),
  language = 'zh-CN',
  profile = 'developer',
  apply = () => {},
  general = () => {},
) {
  return createPreferences(profile, caps, view, apply, general, language, () => store)
}
const key = 'flex-simulator.settings.v1.developer'
test('FPS defaults on, survives a save and ignores obsolete startup preferences', () => {
  const store = storage()
  const p = prefs(store)
  assert.equal(p.getEffectiveSettings().general.showFps, true)
  p.setGeneral({ showFps: false, language: 'zh-CN' })
  p.save()
  assert.equal(prefs(store).getEffectiveSettings().general.showFps, false)
  assert.equal(prefs(store).getEffectiveSettings().general.language, 'zh-CN')
  assert.throws(() => p.setGeneral({ showFps: 1 }))
  const legacy = JSON.parse(p.exportJSON())
  delete legacy.settings.general.showFps
  legacy.settings.general.runStrategy = 'simulate'
  p.importJSON(JSON.stringify(legacy))
  assert.equal(p.getEffectiveSettings().general.showFps, true)
  assert.ok(!('runStrategy' in p.getSettings().general))
})
test('walking preferences round trip, bounded height and legacy camera migration', () => {
  const store = storage()
  const p = prefs(store)
  assert.equal(p.getSettings().general.eyeHeight, 157)
  assert.equal(p.getSettings().general.headBob, true)
  p.setGeneral({ eyeHeight: 165, headBob: false, mouseLook: 'drag' })
  p.save()
  assert.deepEqual(prefs(store).getSettings().general, p.getSettings().general)
  for (const value of [128, 199, 150.5, null, NaN, '168'])
    assert.throws(() => p.setGeneral({ eyeHeight: value }))
  assert.throws(() => p.setGeneral({ headBob: 1 }))
  assert.throws(() => p.setGeneral({ mouseLook: 'auto' }))
  const old = JSON.parse(store.getItem(key))
  const g = old.settings.general
  delete g.eyeHeight
  delete g.headBob
  delete g.mouseLook
  g.installationView = 'free'
  store.setItem(key, JSON.stringify(old))
  assert.deepEqual(prefs(store).getSettings().general, prefs().getSettings().general)
})
test('camera profiles persist independently, old files get defaults and invalid tuning is atomic', () => {
  const p = prefs()
  const legacy = JSON.parse(p.exportJSON())
  const values = { orbitDampingMs: 0, orbitRotation: 75, orbitZoom: 130, lookSpeed: 125, walkSpeed: 150 }
  p.setGeneral(values)
  const tuned = p.exportJSON()
  for (const key of Object.keys(values)) {
    delete legacy.settings.general[key]
    for (const value of [-1, 181, 1.2, '100', null, NaN])
      assert.throws(() => p.setGeneral({ [key]: value }))
    if (key !== 'orbitDampingMs')
      for (const value of [0, 49, 151]) assert.throws(() => p.setGeneral({ [key]: value }))
  }
  assert.equal(p.exportJSON(), tuned)
  p.importJSON(JSON.stringify(legacy))
  assert.equal(p.exportJSON(), prefs().exportJSON())
  assert.equal(p.getSettings().general.orbitDampingMs, 85)
  p.importJSON(tuned)
  assert.equal(p.exportJSON(), tuned)
})
const legacy = 'flex-simulator.graphics.v1.developer'
const old = JSON.stringify({ format: 'flex-graphics/1', settings: { ...defaults, preset: 'low', fps: 60 } })
const presence = [
  'bodyVisible',
  'armSwing',
  'operationHints',
  'directionHints',
  'cueSound',
  'manualActions',
  'objectHighlights',
  'bendAssist',
  'actionSounds',
  'ambientSounds',
]
test('first-person choices remain independent across preview, save, reload, export and reset', () => {
  const store = storage()
  let live
  const p = prefs(store, 'en-US', 'developer', undefined, (g) => {
    live = g
  })
  const original = p.getSettings().general
  for (const name of presence) {
    assert.equal(original[name], true)
    p.setGeneral({ [name]: false })
    assert.deepEqual(p.getSettings().general, { ...original, [name]: false })
    assert.equal(live[name], false)
    assert.equal(p.status, 'changed')
    p.setGeneral({ [name]: true })
    assert.equal(p.status, 'default')
  }
  assert.equal(store.getItem(key), null)
  p.setGeneral({
    bodyVisible: false,
    operationHints: false,
    cueSound: false,
    manualActions: false,
    bendAssist: false,
    actionSounds: false,
    soundVolume: 0,
  })
  const mixed = p.getSettings().general
  const data = p.exportJSON()
  assert.equal(p.save(), true)
  p.reset()
  assert.deepEqual(p.getSettings().general, original)
  assert.deepEqual(prefs(store).getSettings().general, mixed)
  assert.equal(p.load(), true)
  assert.deepEqual(p.getSettings().general, mixed)
  const receiver = prefs(storage(), 'en-US', 'web')
  receiver.importJSON(data)
  assert.deepEqual(receiver.getSettings().general, mixed)
  receiver.importJSON(old)
  assert.deepEqual(receiver.getSettings().general, mixed)
  receiver.reset()
  assert.deepEqual(receiver.getSettings().general, original)
})
test('missing body and cue flags default on without rewriting old files or accepting invalid booleans', () => {
  const store = storage()
  const p = prefs(store)
  p.setGeneral({ ...scenes.deck, eyeHeight: 182, headBob: false, lookSpeed: 95 })
  const prior = JSON.parse(p.exportJSON())
  for (const name of presence) delete prior.settings.general[name]
  delete prior.settings.general.soundVolume
  const previousFile = JSON.stringify(prior)
  store.setItem(key, previousFile)
  const restored = prefs(store)
  assert.equal(restored.status, 'saved')
  assert.equal(restored.getSettings().general.soundVolume, 70)
  assert.deepEqual(restored.getSettings(), p.getSettings())
  assert.equal(store.getItem(key), previousFile)
  restored.setGeneral({ armSwing: false, directionHints: false })
  restored.importJSON(previousFile)
  assert.deepEqual(restored.getSettings(), p.getSettings())
  prior.settings.general.armSwing = false
  restored.importJSON(JSON.stringify(prior))
  assert.deepEqual(restored.getSettings().general, { ...p.getSettings().general, armSwing: false })
  const before = restored.exportJSON()
  for (const name of presence) {
    for (const invalid of [null, 'false', 0, 1, [], {}]) {
      const doc = structuredClone(prior)
      doc.settings.graphics.fps = 120
      doc.settings.general[name] = invalid
      assert.throws(() => restored.importJSON(JSON.stringify(doc)), /Invalid general settings/)
      assert.throws(() => restored.setGeneral({ [name]: invalid }), /Invalid general settings/)
      assert.equal(restored.exportJSON(), before)
    }
  }
})
test('saved master volume accepts integer percentages and rejects malformed or out-of-range input', () => {
  const p = prefs()
  for (const value of [0, 1, 68, 70, 99, 100]) {
    p.setGeneral({ soundVolume: value })
    const clone = prefs()
    clone.importJSON(p.exportJSON())
    assert.equal(clone.getEffectiveSettings().general.soundVolume, value)
  }
  const before = p.exportJSON()
  for (const invalid of [null, -1, 70.5, 101, '70', true, [70], {}]) {
    const doc = JSON.parse(before)
    doc.settings.general.soundVolume = invalid
    assert.throws(() => p.importJSON(JSON.stringify(doc)), /Invalid general settings/)
    assert.throws(() => p.setGeneral({ soundVolume: invalid }), /Invalid general settings/)
    assert.equal(p.exportJSON(), before)
  }
})
test('auto language tracks the browser, a screen selection unlinks it even if unchanged', () => {
  const store = storage(),
    p = prefs(store, 'zh-Hans')
  assert.equal(p.getSettings().general.language, 'en-US')
  assert.equal(p.getEffectiveSettings().general.deviceLanguage, 'en-US')
  p.setGeneral({ language: 'auto' })
  assert.equal(p.getSettings().general.language, 'auto')
  assert.equal(p.getEffectiveSettings().general.deviceLanguage, 'zh-CN')
  p.setGeneral({ language: 'en-US' })
  assert.equal(p.getEffectiveSettings().general.deviceLanguage, 'en-US')
  p.setDeviceLanguage('en-US')
  p.setGeneral({ language: 'zh-CN' })
  assert.equal(p.getEffectiveSettings().general.deviceLanguage, 'en-US')
  p.setGeneral({ deviceLanguage: 'follow' })
  assert.equal(p.getEffectiveSettings().general.deviceLanguage, 'zh-CN')
  p.setGeneral({ language: 'auto' })
  p.save()
  assert.equal(prefs(store, 'fr-FR').getEffectiveSettings().general.deviceLanguage, 'en-US')
})
test('startup presets are editable, independent of graphics, and persist only on save', () => {
  const store = storage(),
    p = prefs(store)
  p.graphics.set('msaa', 2)
  p.setGeneral(scenes.deck)
  p.setGeneral({ camera: 1 })
  assert.equal(p.getSettings().general.environment, 'lab')
  assert.equal(p.getSettings().graphics.msaa, 2)
  assert.equal(store.getItem(key), null)
  p.save()
  const saved = p.getSettings()
  p.reset()
  assert.deepEqual(prefs(store).getSettings(), saved)
  assert.ok(p.load())
  assert.deepEqual(p.getSettings(), saved)
  p.reset()
  p.save()
  assert.deepEqual(prefs(store).getSettings(), prefs().getSettings())
})
test('legacy saves migrate without destructive writes and legacy imports preserve general choices', () => {
  const store = storage()
  store.setItem(legacy, old)
  const p = prefs(store)
  assert.equal(p.status, 'migrated')
  assert.equal(p.getSettings().graphics.fps, 60)
  p.setGeneral({ language: 'en-US', ...scenes.display })
  const g = p.getSettings().general
  p.importJSON(old)
  assert.deepEqual(p.getSettings().general, g)
  assert.equal(store.getItem(key), null)
  p.graphics.setPreset('high')
  p.save()
  assert.equal(JSON.parse(store.getItem(key)).format, 'flex-settings/1')
  assert.equal(store.getItem(legacy), old)
  assert.equal(prefs(store).getSettings().graphics.preset, 'high')
  assert.equal(prefs(store, 'zh-CN', 'web').getSettings().graphics.preset, 'auto')
})
test('scene detail defaults on for both earlier v1 formats, and survives save, load and export', () => {
  const store = storage()
  const p = prefs(store)
  const original = JSON.parse(p.exportJSON())
  delete original.settings.graphics.peripherals
  store.setItem(key, JSON.stringify(original))
  assert.equal(prefs(store).status, 'saved')
  assert.equal(prefs(store).getSettings().graphics.peripherals, true)
  p.graphics.set('peripherals', false)
  assert.equal(p.status, 'changed')
  const exported = p.exportJSON()
  p.save()
  assert.equal(prefs(store).getEffectiveSettings().graphics.peripherals, false)
  p.reset()
  assert.equal(p.getSettings().graphics.peripherals, true)
  assert.ok(p.load())
  assert.equal(p.getSettings().graphics.peripherals, false)
  const web = prefs(storage(), 'en-US', 'web')
  web.importJSON(exported)
  assert.equal(web.getEffectiveSettings().graphics.peripherals, false)
  web.importJSON(JSON.stringify({ format: 'flex-graphics/1', settings: original.settings.graphics }))
  assert.equal(web.getEffectiveSettings().graphics.peripherals, true)
  for (const peripherals of [null, 0, 'false']) {
    original.settings.graphics.peripherals = peripherals
    assert.throws(() => p.importJSON(JSON.stringify(original)))
    assert.equal(p.exportJSON(), exported)
  }
  p.graphics.set('msaa', 2)
  assert.ok(p.save())
  assert.equal(prefs(store).exportJSON(), p.exportJSON())
  assert.equal(prefs(store).getEffectiveSettings().graphics.peripherals, false)
})
test('reject bad fields, mismatched files and partial changes before touching live state', () => {
  const p = prefs()
  const original = p.getSettings()
  const doc = JSON.parse(p.exportJSON())
  for (const patch of [
    { language: 'zh' },
    { deviceLanguage: 'de' },
    { camera: '2' },
    { camera: -1 },
    { environment: 'space' },
    { extra: true },
  ]) {
    const raw = structuredClone(doc)
    Object.assign(raw.settings.general, patch)
    raw.settings.graphics.fps = 120
    assert.throws(() => p.importJSON(JSON.stringify(raw)))
    assert.throws(() => p.setGeneral(patch))
    assert.deepEqual(p.getSettings(), original)
  }
  doc.settings.general.language = 'en-US'
  doc.settings.graphics.msaa = 7
  for (const bad of [
    JSON.stringify(doc),
    'null',
    '',
    old + ' '.repeat(8193),
    '{"format":"flex-static/1","parts":[]}',
  ]) {
    assert.throws(() => p.importJSON(bad))
    assert.deepEqual(p.getSettings(), original)
  }
})
test('a failed graphics or language apply rolls back both sections', () => {
  const change = prefs()
  change.graphics.set('shadow', 4096)
  change.setGeneral({ language: 'zh-CN' })
  for (const fail of ['render', 'language']) {
    const p = prefs(
      storage(),
      'zh-CN',
      'developer',
      (q) => {
        if (fail === 'render' && q.shadow === 4096) throw new Error()
      },
      (g) => {
        if (fail === 'language' && g.language === 'zh-CN') throw new Error()
      },
    )
    const before = p.getSettings()
    assert.throws(() => p.importJSON(change.exportJSON()))
    assert.deepEqual(p.getSettings(), before)
    assert.equal(p.getEffectiveSettings().graphics.shadow, 2048)
  }
})
test('managed mode has no settings persistence, malformed saves can be replaced explicitly', () => {
  const store = storage()
  store.setItem(key, 'invalid')
  const d = prefs(store)
  assert.equal(d.status, 'badStorage')
  d.setGeneral(scenes.deck)
  assert.equal(d.load(), false)
  assert.equal(d.getSettings().general.camera, 2)
  assert.ok(d.save())
  const p = prefs(store, 'zh-CN', 'managed')
  assert.throws(() => p.setGeneral(scenes.deck))
  assert.throws(() => p.importJSON(d.exportJSON()))
  assert.equal(p.save(), false)
  p.setDeviceLanguage('en-US')
  assert.equal(p.getEffectiveSettings().general.language, 'en-US')
  assert.equal(p.getEffectiveSettings().general.deviceLanguage, 'en-US')
})
