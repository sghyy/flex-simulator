import { networkOnly } from './support/network-only.mjs'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const capture = process.env.SHOWROOM_CARD_CAPTURES
if (capture) await mkdir(capture, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5397, open: false, watch: null, hmr: false },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    locale: 'zh-CN',
    reducedMotion: 'reduce',
  })
  await networkOnly(page)
  // Save-data mode must never prefetch a model while browsing.
  await page.addInitScript(() => Object.defineProperty(navigator,'connection',{value:{saveData:true}}))
  const errors = [], models = []
  page.on('request', req => {
    if (req.url().endsWith('.glb')) models.push(req.url())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (entry) => {
    if (entry.type() === 'error' || /GL_INVALID/.test(entry.text())) errors.push(entry.text())
  })
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 180000 })
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  // Observe the actual thumbnails painted into the HUD. Count distinct images
  // and readbacks separately, so a re-rendered duplicate also fails the test.
  await page.evaluate(() => {
    window.cards = { images: new Set(), reads: 0, incomplete: [] }
    const draw = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (img, ...args) {
      if (
        img instanceof HTMLCanvasElement &&
        img.width === 256 &&
        img.height === 192 &&
        !cards.images.has(img)
      ) {
        const pixels = img.getContext('2d').getImageData(0, 0, img.width, img.height).data
        let solid = 0
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 128) solid++
        if (solid < 400 || solid > img.width * img.height * 0.98) cards.incomplete.push(solid)
        cards.images.add(img)
      }
      return draw.call(this, img, ...args)
    }
    const renderer = window.flexDebug.renderer
    const read = renderer.readRenderTargetPixelsAsync
    renderer.readRenderTargetPixelsAsync = function (target, ...args) {
      if (target.width === 256 && target.height === 192) cards.reads++
      return read.call(this, target, ...args)
    }
    flexDebug.actions.config('left')
  })
  async function ready(count, label) {
    await page.waitForFunction((n) => cards.images.size >= n, count, { timeout: 60000 })
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(0)))),
    )
    assert.deepEqual(await page.evaluate(() => cards.incomplete), [])
    if (capture) await page.screenshot({ path: join(capture, label + '.png') })
    console.log(label, await page.evaluate(() => [cards.images.size, cards.reads]))
  }
  async function click(title) {
    const pos = await page.evaluate((name) => flexDebug.hud.regions().find((r) => r.title === name), title)
    assert.ok(pos, 'Missing ' + title)
    await page.mouse.click(pos.x, pos.y)
    await page.waitForFunction(() => !flexDebug.menu.busy)
    assert.equal(await page.evaluate(() => !!flexDebug.menu.installation), false)
  }
  const initial = models.slice()
  await ready(6, 'pipettes')
  assert.deepEqual(models, initial)
  await click('恢复空载')
  await click('选择左安装位')
  await click('单通道 50 µL')
  await page.waitForTimeout(350) // Pass the selection debounce in save-data mode.
  assert.ok(!models.some(url => /\/(single50|ejector1)\.glb$/.test(url)))
  await click('确认变更')
  await click('八通道 1000 µL')
  await ready(6, 'replace')
  await click('确认变更')
  assert.equal(await page.evaluate(() => flexDebug.state.left.part), 'eight1000')
  await click('撤销')
  assert.equal(await page.evaluate(() => flexDebug.state.left.part), 'single50')
  await click('选择夹爪位')
  await ready(7, 'gripper')
  await click('选择机顶')
  await ready(8, 'hepa')
  await click('选择右安装位')
  await ready(8, 'right')
  assert.equal(await page.evaluate(() => cards.reads), 0)
  await click('选择B1')
  await ready(14, 'racks')
  await click('分类 模块')
  await ready(18, 'modules')
  await click('热循环模块 Gen 2')
  await click('确认变更')
  await click('选择A1')
  assert.equal(await page.evaluate(() => flexDebug.menu.selected), 'B1')
  await click('移除部件')
  await ready(18, 'remove')
  await click('确认变更')
  assert.equal(await page.evaluate(() => !!flexDebug.state.B1), false)
  await click('选择D3')
  await click('分类 固定件')
  await ready(24, 'fixtures')
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'en-US' }))
  await ready(24, 'fixtures-en')
  await click('Next page')
  await ready(28, 'stacker')
  await click('Select A3')
  await click('Category Modules')
  await ready(31, 'modules-en')
  await page.setViewportSize({ width: 390, height: 844 })
  await click('Select Left mount')
  await ready(31, 'mobile')
  await click('Close setup')
  assert.equal(await page.evaluate(() => flexDebug.menu.selected), null)
  // Two of the eight workbench thumbnails have already been drawn on B1.
  await page.evaluate(() => flexDebug.actions.tray({ mode: 'library', spot: 'p1' }))
  await ready(37, 'library')
  assert.deepEqual(await page.evaluate(() => [cards.images.size, cards.reads]), [37, 0])
  assert.equal(await page.evaluate(() => flexDebug.renderer.getContext().getError()), 0)
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
