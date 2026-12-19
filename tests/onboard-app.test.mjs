import assert from 'node:assert/strict'
import test from 'node:test'
import { createOnboardApp } from '../src/flex/display/onboardApp.ts'

test('one application keeps the same route, dialog, power and readout when input authority changes', () => {
  let renders = 0, released = 0
  const app = createOnboardApp(() => renders++)
  const events = []
  app.bindDisplay({ leds: on => events.push(on) })
  const session = { active: true, dispose: () => released++ }
  app.bindPlayback(session)
  app.setLanguage('zh-CN')
  app.show('Settings')
  app.state.overlay = 'More'
  const before = structuredClone({ ...app.state, device: undefined })
  const version = app.revision, count = renders
  app.setShowroom(true)
  app.setShowroom(true)
  app.setShowroom(false)
  assert.equal(app.revision, version + 2)
  assert.equal(app.onboard, session)
  assert.deepEqual({ ...app.state, device: undefined }, before)
  assert.equal(renders, count)
  assert.equal(released, 0)
  app.bindPlayback()
  assert.equal(released, 1)
  app.powerDown(false)
  app.setShowroom(true)
  assert.equal(app.state.power, 'off')
  assert.deepEqual(events, [true, false])
  app.bindPlayback(session)
  app.dispose()
  assert.equal(released, 2)
})

test('assembly projections update the display without mesh loads or shared hardware writes', () => {
  const app = createOnboardApp(() => {})
  const a = Object.freeze({ left: { part: 'single50' }, right: { part: 'eight1000' }, extension: { part: 'grip' } })
  app.syncAssembly(a)
  const revision = app.revision
  assert.deepEqual(app.state.instruments, {
    Left: 'Flex 1-Channel 50 µL', Right: 'Flex 8-Channel 1000 µL', Extension: 'Flex Gripper',
  })
  app.syncAssembly(a)
  assert.equal(app.revision, revision)
  app.show('Right')
  app.syncAssembly({ left: { part: 'head200' } })
  assert.equal(app.state.view, 'Instruments')
  assert.equal(app.state.instruments.Left, 'Flex 96-Channel 200 µL')
  assert.equal(app.state.instruments.Right, null)
  app.syncAssembly(a)
  assert.equal(app.state.instruments.Right, 'Flex 8-Channel 1000 µL')
  app.dispose()
})

test('requests made on a previously painted page check current permissions at dispatch', async () => {
  const app = createOnboardApp(() => {})
  const calls = []
  app.bindDeck({ assembly: () => ({}), start: () => calls.push('deck') })
  app.bindInstruments({ assembly: () => ({}), canStart: () => { calls.push('instrument'); return true } })
  app.setModuleControls({ rows: () => [], toggle: id => calls.push(id) })
  app.bindDisplay({
    busy: () => false, doorClosed: () => true, leds: () => {},
    home: async () => calls.push('home'), toggle: async () => calls.push('lights'),
  })
  const start = app.state.controls.start, toggle = app.state.modules.toggle
  app.setShowroom(true)
  start({})
  toggle('module')
  for (const mode of ['attach', 'detach', 'calibrate']) app.begin('Left', mode)
  await app.submit('home')
  assert.deepEqual(calls, [])
  assert.equal(app.state.feedback, 'lab')
  assert.equal(app.state.wizard.current, null)
  app.show('Instruments')
  await app.submit('toggle')
  app.setShowroom(false)
  app.bindPlayback({ active: true, dispose() {} })
  start({})
  app.begin('Left', 'attach')
  assert.equal(app.state.feedback, 'busy')
  assert.deepEqual(calls, ['lights'])
  app.bindPlayback()
  app.show('Instruments')
  start({})
  toggle('module')
  await app.submit('home')
  app.begin('Left', 'attach')
  assert.deepEqual(calls, ['lights', 'deck', 'module', 'home', 'instrument'])
  assert.equal(app.state.wizard.step, 'choose')
  app.dispose()
})

test('LCD mapping round-trips between native pixels and screen geometry without owning the app', async () => {
  const { Mesh, PlaneGeometry, Ray, Vector2, Vector3 } = await import('three')
  const { createScreenSurface } = await import('../src/flex/visual/screenSurface.ts')
  const observers = new Set()
  let renders = 0
  const lcd = {
    canvas: { width: 1024, height: 600 },
    onPaint(fn) { observers.add(fn); return () => observers.delete(fn) },
  }
  const mesh = new Mesh(new PlaneGeometry(2, 1))
  const uv = mesh.geometry.attributes.uv
  // Match the display GLB's top-left origin.
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
  const surface = createScreenSurface(lcd, () => renders++)
  surface.attach(mesh)
  const texture = mesh.material.map
  assert.equal(texture.image, lcd.canvas)
  const initial = texture.version
  observers.forEach(fn => fn())
  assert.equal(texture.version, initial + 1)
  assert.equal(renders, 1)
  const hit = surface.hit(new Vector2(0.25, 0.75))
  assert.deepEqual(hit, { screen: true, x: 256, y: 450 })
  assert.deepEqual(surface.point(hit.x, hit.y), new Vector3(-0.5, -0.25, 0))
  const direction = new Vector3(0, 0, -1)
  assert.ok(surface.behindCasing(new Ray(new Vector3(0, 0, 1), direction)))
  assert.ok(!surface.behindCasing(new Ray(new Vector3(2, 0, 1), direction)))
  surface.dispose()
  assert.equal(observers.size, 0)
})
