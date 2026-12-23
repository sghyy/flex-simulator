import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import { screenTap } from './screen-touch.mjs'
const server = await createServer({
  server: { host: '127.0.0.1', port: 5327, hmr: false, watch: null, open: false },
})
await server.listen()
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
const out = process.env.FLEX_INSTRUMENT_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' })
const errors = []
p.on('pageerror', (e) => {
  console.error(e)
  errors.push(e.message)
})
p.on('console', (e) => {
  if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 200))
})
const d = (fn, arg) => p.evaluate(fn, arg)
const wait = (fn, arg) => p.waitForFunction(fn, arg, { timeout: 15000 })
const tap = (x = 900, y = 522) => screenTap(p, x, y)
const step = (name) => wait((name) => flexDebug.machine.screen.instrumentStep === name, name)
const hud = async (title) => {
  const b = await d((title) => flexDebug.hud.regions().find((r) => r.title === title), title)
  assert.ok(b, title + ' in ' + (await d(() => flexDebug.hud.regions().map((r) => r.title))))
  await p.mouse.click(b.x, b.y)
}
const state = () => d(() => flexDebug.state)
const shot = async (name) => {
  if (!out) return
  await wait(() => !flexDebug.view.transitioning)
  await p.waitForTimeout(140)
  await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 94 })
}
const idle = () => wait(() => !flexDebug.menu.busy && !flexDebug.menu.installation)
const skip = () => p.keyboard.press('s')
const progress = (action) =>
  wait(
    (a) =>
      flexDebug.machine.screen.instrumentStep === 'busy:' + a &&
      flexDebug.menu.installation?.phase === 'moving',
    action,
  )
async function sample(action, marks) {
  await progress(action)
  if (out) {
    // Advance the production clock in deterministic increments between captures.
    for (const [name, f] of Object.entries(marks)) {
      await d((f) => {
        const { installation, menu } = flexDebug
        const i = installation.instruments
        const s = menu.installation
        if (s.paused) s.pause()
        let at = performance.now() + 1000
        i.tick(at)
        while (i.elapsed !== undefined && i.elapsed < i.duration * f) i.tick((at += 40))
        s.pause()
      }, f)
      await shot(name)
    }
  }
  await skip()
}
async function next(wanted) {
  await tap()
  await step(wanted)
}
async function enter(y = 172, dual = false) {
  await tap(500, y)
  if (y !== 380) {
    await step('choose')
    if (dual) await tap(500, 320)
    await next('before')
  } else await step('before')
}
async function select(title) {
  await tap()
  await wait(() => flexDebug.menu.installation?.phase === 'select')
  await shot(title.startsWith('96') ? 'choose96' : 'choose')
  await hud(title)
}
async function done() {
  await tap()
  await idle()
  await step(null)
  assert.deepEqual(
    await d(() => {
      const { machine: m } = flexDebug
      return [
        m.anchors.get('left').parent.position.y,
        m.anchors.get('right').parent.position.y,
        m.anchors.get('extension').parent.position.x,
        m.anchors.get('extension').parent.parent.position.z,
        Boolean(m.root.getObjectByName('Calibration.Probe')),
        Boolean(m.root.getObjectByName('Install.Tools')),
        m.root.getObjectByName('PROBE_CONTACT_PIN').visible,
      ]
    }),
    [0, 0, 0.4772, -0.4938, false, false, true],
  )
}
const reduced = (value) => p.emulateMedia({ reducedMotion: value ? 'reduce' : 'no-preference' })
try {
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 90000 })
  await p.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  // This suite times automatic playback. Physical interactions have a separate test.
  await p.evaluate(() => flexDebug.preferences.setGeneral({ manualActions: false }))
  await d(() => flexDebug.actions.preset('empty'))
  await idle()
  await d(() => flexDebug.actions.environment('lab'))
  await p.keyboard.press('4')
  await tap(620, 57)
  await shot('instruments')
  console.log('Single channel · guided, pause, skip, cancel')
  await enter()
  await shot('before')
  await tap()
  await progress('front')
  await p.keyboard.press('Space')
  assert.equal(await d(() => flexDebug.menu.installation.paused), true)
  await wait(() => !flexDebug.view.transitioning)
  const lockedPose = await d(() => flexDebug.camera.matrixWorld.toArray())
  for (const key of ['f', '1', '2', '3', '4']) await p.keyboard.press(key)
  await p.mouse.move(337, 317)
  await p.mouse.down()
  await p.mouse.move(440, 380, { steps: 4 })
  await p.mouse.up()
  assert.equal(await d(() => flexDebug.view.locked), true)
  assert.equal(await d(() => flexDebug.view.transitioning), false)
  assert.deepEqual(await d(() => flexDebug.camera.matrixWorld.toArray()), lockedPose)
  await p.keyboard.press('Space')
  await sample('front', { gantry: 0.55 })
  await step('mount')
  const pose = await d(() => flexDebug.installation.instruments.pose)
  assert.ok(Math.abs(pose.x + 463.7) < 0.001 && Math.abs(pose.y + 323.3) < 0.001)
  await shot('mount')
  await select('1 通道 50 µL')
  await progress('attach')
  assert.deepEqual(await state(), {})
  await p.keyboard.press('Escape')
  await idle()
  assert.equal(await d(() => flexDebug.view.locked), false)
  assert.deepEqual(await state(), {})
  await enter()
  await tap()
  await sample('front', {})
  await step('mount')
  await select('1 通道 50 µL')
  await sample('attach', { slide: 0.15, align: 0.305, tighten: 0.49, tighten2: 0.814 })
  await step('attached')
  await shot('attached')
  const first = await state()
  assert.equal(first.left.part, 'single50')
  await next('probe')
  await shot('guide-probe')
  await tap()
  await sample('attachProbe', { dock: 0.025, transfer: 0.5, probe: 0.96 })
  await sample('calibrate', { travel: 0.2, touch: 0.51 })
  await step('removeProbe')
  await tap()
  await sample('removeProbe', { returning: 0.86 })
  await step('calibrated')
  await shot('calibrated')
  await tap()
  await sample('home', {})
  await idle()
  assert.deepEqual(await state(), first)
  console.log('Gripper · front, rear and storage')
  await enter(380)
  await tap()
  await sample('front', {})
  await step('mount')
  await shot('guide-grip')
  await tap()
  await sample('attach', { grip: 0.14, grip1: 0.49, grip2: 0.82 })
  await step('attached')
  await next('frontPin')
  const withGrip = await state()
  assert.equal(withGrip.extension.part, 'grip')
  await shot('guide-pin')
  await tap()
  await sample('frontPin', { frontPin: 0.91 })
  await sample('calibrateFront', { frontJaw: 0.5 })
  await step('rearPin')
  await tap()
  await sample('rearPin', { swap: 0.5 })
  await sample('calibrateRear', { rearJaw: 0.5 })
  await step('storePin')
  await tap()
  await sample('storePin', { store: 0.97 })
  await step('calibrated')
  await reduced(true)
  await done()
  assert.deepEqual(await state(), withGrip)
  console.log('96 channels · clear other mount, carriage, plate, head and temporary chute')
  assert.ok(
    await d(() => flexDebug.actions.commitInstallation({ kind: 'set', slot: 'D3', part: 'chuteCovered' })),
  )
  const chute = (await state()).D3
  await enter(276, true)
  await next('detach')
  await next('cleared')
  assert.equal((await state()).left, undefined)
  await reduced(false)
  await tap()
  await sample('front96', { lower: 0.64 })
  await step('carriage')
  await shot('guide-carriage')
  await tap()
  await sample('unlockCarriage', { unlock: 0.52 })
  await step('plate')
  await tap()
  await sample('fitPlate', { plate: 0.5, plateIn: 0.95 })
  await sample('fitPlate', { plateReady: 0.77 })
  await step('mount')
  await shot('guide-head')
  await select('96 通道 200 µL')
  await sample('attach96', { head: 0.12, head1: 0.31, head2: 0.51, head3: 0.705, head4: 0.89 })
  await step('attached')
  assert.equal((await state()).left.part, 'head200')
  const withHead = await state()
  await next('probe')
  await tap()
  await sample('attachProbe', { headProbe: 0.93 })
  await step('removeChute')
  await shot('guide-chute')
  await tap()
  await sample('removeChute', { liftChute: 0.5 })
  await sample('calibrate', { scan96: 0.51 })
  await step('removeProbe')
  assert.deepEqual(await state(), withHead)
  const chuteShown = () =>
    d(() => flexDebug.machine.installed.get(flexDebug.state.D3.id).getObjectByName('mod-chute').visible)
  assert.equal(await chuteShown(), false)
  await reduced(true)
  await next('returnChute')
  await next('calibrated')
  assert.equal(await chuteShown(), true)
  await done()
  assert.deepEqual(await state(), withHead)
  await tap(500, 172)
  await tap(274, 522)
  await step('before')
  await next('detach')
  await next('takePlate')
  await next('lock')
  await next('detached')
  await done()
  assert.deepEqual(await state(), { extension: withGrip.extension, D3: chute })
  console.log('Right eight-channel · independent calibration, abort and return')
  await enter(276)
  await next('mount')
  await select('8 通道 1000 µL')
  await step('attached')
  await next('probe')
  await next('removeProbe')
  await next('calibrated')
  await done()
  const eight = await state()
  assert.equal(eight.right.part, 'eight1000')
  await tap(500, 276)
  await tap(750, 522)
  await step('before')
  await next('probe')
  await reduced(false)
  await tap()
  await sample('attachProbe', {})
  await progress('calibrate')
  await p.keyboard.press('Escape')
  await idle()
  assert.deepEqual(await state(), eight)
  assert.equal(await d(() => flexDebug.machine.root.getObjectByName('PROBE_CONTACT_PIN').visible), true)
  await reduced(true)
  await tap(500, 276)
  await tap(274, 522)
  await next('detach')
  await next('detached')
  await done()
  assert.ok(!(await state()).right)
  await tap(500, 380)
  await tap(274, 522)
  await next('detach')
  await next('detached')
  await done()
  assert.deepEqual(await state(), { D3: chute })
  console.log('Occupied deck · wizard back, async cancellation, retry, independent calibration')
  await d(() => flexDebug.actions.commitInstallation({ kind: 'set', slot: 'C2', part: 'magnetic' }))
  await d(() => flexDebug.actions.commitInstallation({ kind: 'set', slot: 'D1', part: 'temperature' }))
  const deck = await state()
  const visibility = () =>
    d(() => ['C2', 'D1'].map((k) => flexDebug.machine.installed.get(flexDebug.state[k].id).visible))
  const countPlate = () => d(() => flexDebug.machine.root.getObjectsByProperty('name', 'bridge96').length)
  await enter(172, true)
  await next('carriage')
  assert.deepEqual(await visibility(), [false, false])
  await next('plate')
  await next('mount')
  assert.equal(await countPlate(), 1)
  await tap(96, 522)
  await step('before')
  assert.equal(await countPlate(), 0)
  await p.keyboard.press('Escape')
  await idle()
  assert.deepEqual(await visibility(), [true, true])
  assert.deepEqual(await state(), deck)
  await enter()
  await next('mount')
  await d(() => {
    const m = flexDebug.machine,
      old = m.instrumentPreview
    m.instrumentPreview = (part) =>
      new Promise((resolve) => {
        window.releasePreview = async () => {
          m.instrumentPreview = old
          resolve(await old(part))
        }
      })
  })
  await select('1 通道 1000 µL')
  await wait(() => !!window.releasePreview)
  await p.keyboard.press('Escape')
  await idle()
  await d(() => window.releasePreview())
  assert.ok(await d(() => !flexDebug.machine.root.getObjectByName('Install.single1000')))
  assert.deepEqual(await state(), deck)
  await enter(172, true)
  await next('carriage')
  await next('plate')
  await next('mount')
  await d(() => {
    const m = flexDebug.machine,
      old = m.instrumentPreview
    m.instrumentPreview = async () => {
      m.instrumentPreview = old
      throw new Error('Simulated preview failure')
    }
  })
  await select('96 通道 1000 µL')
  await step('error')
  assert.equal(await countPlate(), 1)
  assert.deepEqual(await state(), deck)
  await select('96 通道 1000 µL')
  await step('attached')
  await next('probe')
  await next('removeChute')
  await next('removeProbe')
  assert.equal(await chuteShown(), false)
  await p.keyboard.press('Escape')
  await step('exit')
  await tap(740, 522)
  await idle()
  assert.equal(await chuteShown(), true)
  assert.deepEqual(await visibility(), [true, true])
  assert.equal(await countPlate(), 1)
  const finalLayout = await state()
  assert.equal(finalLayout.left.part, 'head1000')
  assert.deepEqual(finalLayout.D1, deck.D1)
  await tap(500, 172)
  await tap(750, 522)
  await next('probe')
  await next('removeChute')
  await next('removeProbe')
  await next('returnChute')
  await next('calibrated')
  await done()
  assert.deepEqual(await state(), finalLayout)
  await d(() => flexDebug.actions.history('undo'))
  await idle()
  assert.deepEqual(await state(), deck)
  assert.deepEqual(errors, [])
  console.log(
    'Verified physical touches, mount transforms, no early writes, cleanup, identities and no WebGL errors',
  )
} catch (e) {
  console.log(
    await d(() => ({
      state: flexDebug.state,
      step: flexDebug.machine.screen.instrumentStep,
      phase: flexDebug.menu.installation?.phase,
      pose: flexDebug.installation.instruments.pose,
      buttons: flexDebug.hud.regions().map((r) => r.title),
    })),
    errors,
  )
  await shot('failed')
  throw e
} finally {
  await browser.close()
  await server.close()
}
