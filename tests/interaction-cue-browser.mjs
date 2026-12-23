import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { approachScreen, screenPosition, screenTap } from './screen-touch.mjs'

const out = process.env.FLEX_CUE_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5396, strictPort: true, hmr: false, open: false, watch: null },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 180))
  })
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 90000 })
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  const read = (fn, a) => page.evaluate(fn, a)
  const wait = (fn, a) => page.waitForFunction(fn, a, { timeout: 30000 })
  const idle = async () => {
    await wait(() => !flexDebug.menu.switching && !flexDebug.view.transitioning)
    await read(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
  }
  const cue = () => read(() => flexDebug.hud.cues.current)
  const arrow = () => read(() => flexDebug.hud.cues.arrow)
  const tones = () => read(() => flexDebug.hud.cues.chimes)
  const shot = async (name) => {
    if (out) await page.screenshot({ path: resolve(out, 'cue-' + name + '.jpg'), quality: 95 })
  }
  const click = async (title) => {
    const b = await read((title) => flexDebug.hud.regions().find((v) => v.title === title), title)
    assert.ok(b, title)
    await page.mouse.click(b.x, b.y)
  }
  const distant = async (away) => {
    await read((away) => {
      const { view, camera, machine, menu } = flexDebug
      const eye = camera.position.clone().set(0.23, view.eyeHeight, 2.05)
      const aim = away ? eye.clone().set(2, view.eyeHeight, 2.05) : machine.screenPoint(512, 300)
      view.standAt(eye, aim, true)
      menu.index = -1
    }, away)
    await idle()
  }
  await page.keyboard.press('e')
  await idle()
  await distant(false)
  const point = await screenPosition(page, 512, 300)
  assert.ok(point)
  await page.mouse.click(point.x, point.y)
  await wait(() => flexDebug.hud.cues.current?.key === 'reach')
  assert.equal((await cue()).kind, 'blocked')
  const count = await tones()
  await shot('far')
  await page.keyboard.press('4')
  await distant(true)
  assert.equal(await arrow(), undefined)
  await wait(() => !!flexDebug.hud.cues.arrow)
  assert.equal(await read(() => flexDebug.menu.message), '')
  assert.ok((await arrow()).x < 40)
  assert.equal(await tones(), count)
  await shot('away')
  await read(() =>
    flexDebug.preferences.setGeneral({ directionHints: false, operationHints: false, cueSound: false }),
  )
  await idle()
  assert.equal(await arrow(), undefined)
  assert.match(await page.locator('#hint').textContent(), /距离太远/)
  await read(() =>
    flexDebug.preferences.setGeneral({ directionHints: true, operationHints: true, cueSound: true }),
  )
  await idle()
  assert.ok(await arrow())
  assert.equal(await tones(), count)
  await distant(false)
  assert.equal(await arrow(), undefined)
  await page.keyboard.press('1')
  await idle()
  await approachScreen(page)
  await idle()
  assert.equal((await cue()).kind, 'action')
  await shot('ready')
  await screenTap(page, 926, 60)
  await idle()
  assert.equal(await cue(), undefined)
  console.log('Distance, repeat click, delayed direction, settings, arrival and real screen tap verified')

  // This test follows the automatic installation and USB-choice path.
  // Keep the default hands-on experience enabled outside this browser context.
  await read(() => flexDebug.preferences.setGeneral({ manualActions: false }))
  await idle()
  await screenTap(page, 721, 400)
  const start = async () => {
    for (const [x, y] of [
      [340, 402],
      [775, 432],
      [775, 482],
    ])
      await screenTap(page, x, y)
    await wait(() => flexDebug.installation.pose?.step === 'loosen')
  }
  const choose = async (bank) => {
    await wait(
      (bank) =>
        flexDebug.installation.pose?.step === 'choose' &&
        flexDebug.menu.installation?.bank === bank &&
        !flexDebug.view.transitioning,
      bank,
    )
    await idle()
    assert.equal((await cue()).key, 'usb:C1')
  }
  await start()
  await click('暂停')
  await idle()
  assert.equal(await cue(), undefined)
  await shot('paused')
  await click('继续')
  await click('跳过动画')
  await choose(-1)
  await shot('usb-left')
  await page.keyboard.press('Escape')
  await wait(() => !flexDebug.menu.installation)
  await idle()
  assert.equal(await cue(), undefined)
  assert.equal(await arrow(), undefined)
  assert.ok(await read(() => !flexDebug.state.C1))
  await shot('cancel')
  await start()
  await click('跳过动画')
  await choose(-1)
  const usbCount = await tones()
  await click('查看右侧接口')
  await choose(1)
  assert.equal(await tones(), usbCount)
  await page.keyboard.press('v')
  await wait(() => !!(document.pointerLockElement && flexDebug.menu.cursor))
  // Place the captured white pointer at the actual socket, independently
  // of the number buttons. A selection must remove the waiting prompt.
  await read(() => {
    const { camera, scene, renderer, menu, hud } = flexDebug
    const marker = scene.getObjectByName('Installation · USB').getObjectByName('USB-6')
    const p = marker.getWorldPosition(camera.position.clone()).project(camera)
    const { clientWidth: w, clientHeight: h } = renderer.domElement
    const x = Math.round(((1 + p.x) * w) / 2),
      y = Math.round(((1 - p.y) * h) / 2)
    if (hud.hit(x, y) || menu.installation.pick((2 * x) / w - 1, 1 - (2 * y) / h) !== 6)
      throw Error('USB-6 not clear')
    const pt = menu.cursor
    const n = Math.ceil(Math.hypot(pt.x - x, pt.y - y) / 60)
    for (let i = n; i > 0; i--)
      document.dispatchEvent(
        new MouseEvent('mousemove', {
          movementX: Math.round((x - pt.x) / i),
          movementY: Math.round((y - pt.y) / i),
        }),
      )
  })
  await idle()
  await shot('usb')
  await page.mouse.down()
  await page.mouse.up()
  await wait(() => flexDebug.installation.pose?.step === 'plug' || !!flexDebug.state.C1)
  await idle()
  assert.equal(await cue(), undefined)
  await wait(() => !flexDebug.menu.installation && flexDebug.state.C1?.usbPort === 6)
  assert.equal(await arrow(), undefined)
  assert.deepEqual(errors, [])
  console.log(
    'Pause, resume, skip, USB cancellation, both banks and physical USB-6 verified. Chimes:',
    await tones(),
  )
} finally {
  await browser?.close()
  await server.close()
}
