import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

// Rephotograph the cabinet, tip of the worktop and distant room without
// changing the eye height, lighting or projection between captures.
const out = process.env.FLEX_DRAWER_CAPTURE
const prior = process.argv.includes('--before')
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5489, open: false, hmr: false, watch: null },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 220))
  })
  const read = (fn, arg) => page.evaluate(fn, arg)
  const idle = async () => {
    await page.waitForFunction(
      () => !flexDebug.view.transitioning && !flexDebug.menu.switching && !flexDebug.menu.busy,
    )
    await read(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  async function shot(name, x, z, aim, amount = 0, kind) {
    await read(
      ({ x, z, aim, amount, kind }) => {
        const { camera, studio, view } = flexDebug
        const eye = camera.position.clone().set(x, view.eyeHeight, z)
        studio.drawer?.setOpen(amount)
        studio.drawer?.highlight(kind)
        view.standAt(eye, eye.clone().fromArray(aim), true)
      },
      { x, z, aim, amount, kind },
    )
    await idle()
    const [gl, position, frame] = await read(() => {
      const { renderer, camera, frames } = flexDebug
      return [renderer.getContext().getError(), camera.position.toArray(), frames]
    })
    console.log(name, position, frame)
    assert.equal(gl, 0)
    if (out)
      await page.screenshot({
        path: resolve(out, 'lab-' + (prior ? 'before-' : '') + name + '.jpg'),
        quality: 96,
      })
  }
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  await read(() => {
    flexDebug.graphics.setPreset('high')
    flexDebug.preferences.setGeneral({ bodyVisible: false, eyeHeight: 157 })
  })
  assert.equal(await read(() => !!flexDebug.studio.drawer), false)
  await page.keyboard.press('e')
  await idle()
  await page.keyboard.press('h')
  await idle()
  await page.waitForTimeout(2500)
  assert.equal(await read(() => flexDebug.menu.environment), 'lab')
  if (!prior) assert.equal(await read(() => !!flexDebug.studio.drawer), true)
  await shot('cabinet', -1.04, 1.01, [-1.18, -0.24, 0.08])
  await shot('tools', -1.235, 0.65, [-1.235, -0.285, 0.274])
  await shot('mat', -0.568, 0.424, [-0.568, -0.149, -0.029])
  await shot('aisle', -2.4, 1.88, [0.18, -0.02, -0.14])
  await shot('cabinet-wall', -1.25, -1.57, [-2.2, 0.34, -3.22])
  await shot('window', 1.93, 1.76, [-2.1, 0.32, 2.08])
  await shot('entrance', 0.192, 1.32, [0.232, 0.26, -0.13])
  if (!prior) {
    await shot('storage', -0.64, 1.01, [-0.01, 0.47, 2.62])
    await shot('glazing', 1.47, 1.402, [3.59, 0.37, -0.64])
    await shot('pull', -1.08, 0.846, [-1.24, -0.24, 0.08], 0, 'handle')
    await shot('open', -1.235, 0.65, [-1.235, -0.285, 0.274], 1)
    await shot('pick', -1.16, 0.662, [-1.235, -0.285, 0.274], 1, 'tray')
    await shot('side', -1.97, 0.622, [-1.2, -0.278, 0.255], 1)
    await shot('place', -0.568, 0.424, [-0.568, -0.149, -0.029], 0, 'pad')
    await shot('closed', -1.04, 1.01, [-1.18, -0.24, 0.08])
    const start = await read(() => flexDebug.frames)
    await page.waitForTimeout(520)
    assert.equal(await read(() => flexDebug.frames), start)
    await page.keyboard.press('e')
    await idle()
    assert.equal(await read(() => !!flexDebug.studio.drawer), false)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
