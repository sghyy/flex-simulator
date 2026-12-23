import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenTap } from './screen-touch.mjs'

const server = await createServer({
  server: { host: '127.0.0.1', port: 5249, hmr: false, watch: null, open: false },
})
await server.listen()
const out = process.env.FLEX_MODES_CAPTURE
if (out) mkdirSync(out, { recursive: true })
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text())
  })
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 90000 })
  await p.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  // This suite times automatic playback. Physical interactions have a separate test.
  await p.evaluate(() => flexDebug.preferences.setGeneral({ manualActions: false }))
  const d = (fn) => p.evaluate(fn)
  const wait = (fn) => p.waitForFunction(fn, undefined, { timeout: 45000 })
  const assembly = () => d(() => window.flexDebug.state)
  const view = () => d(() => window.flexDebug.camera.matrixWorld.toArray())
  const touch = (x, y) => screenTap(p, x, y)
  const capture = async (name) => {
    if (!out) return
    await p.mouse.move(5, 5)
    await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 95 })
  }
  const locked = () => d(() => flexDebug.view.locked)
  const lens = () => d(() => flexDebug.camera.getEffectiveFOV())
  const bank = async (side) => {
    await p.waitForFunction(
      (side) =>
        flexDebug.installation.pose?.step === 'choose' &&
        flexDebug.menu.installation.bank === side &&
        !flexDebug.view.transitioning,
      side,
    )
    assert.equal(await locked(), true)
    assert.equal(await d(() => flexDebug.guide.station), side < 0 ? 'usbLeft' : 'usbRight')
  }
  const socket = (port) =>
    p.evaluate((id) => {
      const { camera, scene, renderer, menu, hud } = flexDebug
      camera.updateMatrixWorld()
      const marker = scene.getObjectByName('Installation · USB').getObjectByName('USB-' + id)
      const point = marker.getWorldPosition(camera.position.clone()).project(camera)
      const { clientWidth: width, clientHeight: height } = renderer.domElement
      const x = Math.round(((point.x + 1) * width) / 2)
      const y = Math.round(((1 - point.y) * height) / 2)
      if (Math.abs(point.z) > 1 || x < 0 || x >= width || y < 0 || y >= height || hud.hit(x, y)) return null
      const hit = menu.installation.pick((2 * x) / width - 1, 1 - (2 * y) / height)
      return hit === id ? { x, y } : null
    }, port)
  const region = async (title) => {
    const button = await p.evaluate(
      (label) => window.flexDebug.hud.regions().find((r) => r.title === label),
      title,
    )
    assert.ok(button, title)
    await p.mouse.click(button.x, button.y)
  }
  const settled = () =>
    wait(
      () =>
        !window.flexDebug.menu.installation && !window.flexDebug.menu.busy && !flexDebug.view.transitioning,
    )
  const start = async () => {
    const removing = !!(await assembly()).C1
    if (removing) {
      await touch(389, 402) // small × on the device
      assert.equal(await d(() => !!flexDebug.menu.installation), false)
      await touch(634, 456)
    } else {
      await touch(340, 402)
      await touch(775, 432) // Modules
      await touch(775, 482) // Temperature Module GEN2
    }
  }
  const skip = () => region('跳过动画')
  const original = await assembly()
  await d(() => flexDebug.actions.environment('lab'))
  const initialLens = await lens()
  await touch(926, 60)
  await touch(721, 400)
  await start()
  await wait(() => window.flexDebug.installation.pose?.step === 'loosen')
  await region('暂停')
  await wait(() => !flexDebug.view.transitioning)
  assert.equal(await locked(), true)
  assert.equal(await d(() => flexDebug.guide.station), 'deckLeft')
  const deckView = await view()
  const paused = await d(() => window.flexDebug.installation.pose)
  for (const key of ['1', '2', '3', '4', '5', '6', 'e', 'f', 'd']) await p.keyboard.press(key)
  await p.mouse.move(218, 420)
  await p.mouse.down()
  await p.mouse.move(240, 360, { steps: 3 })
  await p.mouse.up()
  await p.mouse.wheel(0, -210)
  await p.waitForTimeout(130)
  assert.equal(await locked(), true)
  assert.equal(await lens(), initialLens)
  assert.deepEqual(await view(), deckView)
  assert.deepEqual(await d(() => window.flexDebug.installation.pose), paused)
  assert.equal(await d(() => flexDebug.hud.regions().some((r) => r.title === '切换安装镜头')), false)
  await region('继续')
  await wait(() => !flexDebug.menu.installation.paused)
  if (out) {
    await wait(
      () => flexDebug.installation.pose?.step === 'seat' && flexDebug.installation.pose.progress > 0.37,
    )
    await capture('deck')
    assert.deepEqual(await view(), deckView)
  }
  await skip()
  await bank(-1)
  assert.ok(await socket(2))
  assert.deepEqual(await assembly(), original)
  await p.keyboard.press('Escape')
  await settled()
  assert.equal(await locked(), false)
  assert.deepEqual(await assembly(), original)
  assert.equal(await d(() => !!window.flexDebug.machine.root.getObjectByName('Install.C1')), false)
  await start()
  await wait(() => window.flexDebug.installation.pose?.step === 'loosen')
  await skip()
  await bank(-1)
  await region('查看右侧接口')
  await bank(1)
  assert.equal(await lens(), initialLens)
  const right = await socket(6)
  assert.ok(right, 'USB-6 visible and pickable on the right bank')
  await capture('ports')
  // Click USB-6 on the physical right bank, not the number toolbar.
  await p.keyboard.press('v')
  await wait(() => !!(document.pointerLockElement && flexDebug.menu.cursor))
  const beforePick = await view()
  await p.evaluate(({ x, y }) => {
    const pt = flexDebug.menu.cursor
    const n = Math.ceil(Math.hypot(pt.x - x, pt.y - y) / 65)
    for (let i = n; i > 0; i--)
      document.dispatchEvent(
        new MouseEvent('mousemove', {
          movementX: Math.round((x - pt.x) / i),
          movementY: Math.round((y - pt.y) / i),
        }),
      )
  }, right)
  assert.deepEqual(await view(), beforePick)
  assert.deepEqual(await d(() => flexDebug.menu.cursor), right)
  await p.mouse.down()
  await p.mouse.up()
  await wait(() => window.flexDebug.installation.pose?.step === 'plug' || !!window.flexDebug.state.C1)
  await settled()
  assert.equal(await d(() => !!document.pointerLockElement), true)
  await p.keyboard.press('v')
  await wait(() => !document.pointerLockElement && !flexDebug.menu.captured)
  const installed = await assembly()
  assert.equal(await locked(), false)
  assert.equal(installed.C1.part, 'temperature')
  assert.equal(installed.C1.usbPort, 6)
  await d(() => window.flexDebug.actions.history('undo'))
  await settled()
  assert.deepEqual(await assembly(), original)
  await d(() => window.flexDebug.actions.history('redo'))
  await settled()
  assert.deepEqual(await assembly(), installed)
  console.log('Fixed guided view · pause lock, physical USB-6, undo and redo verified', right)
  await start()
  await wait(() => window.flexDebug.installation.pose?.step === 'plug')
  await skip()
  await settled()
  assert.equal(await locked(), false)
  assert.equal(await lens(), initialLens)
  assert.deepEqual(await assembly(), original)
  await start()
  await wait(() => window.flexDebug.installation.pose?.step === 'loosen')
  await skip()
  await bank(-1)
  await region('查看右侧接口')
  await bank(1)
  await region('查看左侧接口')
  await bank(-1)
  await region('USB-2')
  await settled()
  assert.equal((await assembly()).C1.usbPort, 2)
  assert.equal(await locked(), false)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await start()
  await wait(() => !window.flexDebug.state.C1)
  await settled()
  assert.deepEqual(await assembly(), original)
  await start()
  await wait(() => window.flexDebug.installation.pose?.step === 'choose')
  assert.deepEqual(await assembly(), original)
  await region('USB-5')
  await settled()
  assert.equal((await assembly()).C1.usbPort, 5)
  assert.equal(await locked(), false)
  assert.equal(await lens(), initialLens)
  assert.deepEqual(errors, [])
  console.log('Reversible bank selection, fixed lens, release, removal and reduced motion verified')
} finally {
  await browser?.close()
  await server.close()
}
