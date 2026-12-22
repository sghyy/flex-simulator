import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false, watch: null, hmr: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/zoom-check', r => r.fulfill({
    contentType: 'text/html', body: '<style>*{box-sizing:border-box}body{margin:0}canvas{width:100vw;height:100vh;display:block}</style><canvas id="scene" tabindex="0"></canvas>',
  }))
  await page.goto(server.resolvedUrls.local[0] + 'zoom-check')
  await page.evaluate(async () => {
    const { createScreen } = await import('/src/flex/display/screen.ts')
    const { createDisplayZoom } = await import('/src/ui/displayZoom.ts')
    const { loadDisplayFonts } = await import('/src/flex/display/displayFonts.ts')
    await loadDisplayFonts()
    const canvas = document.querySelector('#scene')
    const screen = createScreen()
    const menu = { environment: 'show' }
    const events = []
    const sceneEvents = []
    canvas.addEventListener('pointerdown', () => sceneEvents.push('down'))
    window.addEventListener('keydown', () => sceneEvents.push('key'))
    const assembly = { left: { part: 'eight50', id: 'existing' } }
    screen.syncAssembly(assembly)
    screen.setShowroom(true)
    screen.bindDeck({ assembly: () => assembly, start: () => events.push('hardware') })
    const glass = { readable: false, visible: false, bounds: { left: 20, top: 186, right: 310, bottom: 380 } }
    const zoom = createDisplayZoom({
      canvas, screen, menu, guide: { reach: () => glass },
      view: { transitioning: false }, work: { allowGlass: () => true },
      clearInputs() {}, transitioning: () => !!menu.switching, visible: () => glass.visible,
      update: () => zoom.sync(),
    })
    const run = { id: 'movie', status: 'running', step: 1, total: 400, elapsedMs: 3000, title: 'Sample',
      actionAt: step => ({ en: 'Step ' + step, label: '步骤 ' + step }) }
    const replay = () => screen.bindPlayback({
      list: () => [], run: () => run, toggle() {
        run.status = run.status === 'running' ? 'paused' : 'running'
        events.push(run.status)
      },
    })
    window.z = { screen, zoom, events, sceneEvents, menu, glass, replay, run }
    zoom.sync()
  })
  const launch = page.locator('#lcd-expand')
  const lcd = page.locator('#lcd-zoom canvas')
  const close = page.locator('#lcd-zoom button:last-of-type')
  const key = () => page.evaluate(() => JSON.parse(z.screen.pressKey))
  const state = () => page.evaluate(() => z.screen.canvas.toDataURL())
  const events = () => page.evaluate(() => z.events)
  const point = async (x, y) => {
    const box = await lcd.boundingBox()
    return { x: box.x + x * box.width / 1024, y: box.y + y * box.height / 600 }
  }
  const tap = async (x, y) => {
    const pt = await point(x, y)
    await page.touchscreen.tap(pt.x, pt.y)
  }
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    const box = await lcd.boundingBox()
    assert.ok(box.width <= width && box.height <= height && box.x >= 0 && box.y > 43, JSON.stringify(box))
    assert.ok(Math.abs(box.width / box.height - 1024 / 600) < .005, JSON.stringify(box))
    assert.ok(box.width > Math.min(width, (height-64) * 1024/600) * .92, JSON.stringify(box))
  }
  assert.ok(await launch.isHidden())
  await page.evaluate(() => { z.glass.readable = true; z.zoom.sync() })
  assert.ok(await launch.isHidden(), 'occluded display')
  await page.evaluate(() => { z.glass.visible = true; z.zoom.sync() })
  await page.evaluate(() => { z.glass.visible = false })
  await launch.tap()
  assert.ok(!await lcd.count(), 'check the actual scene again at activation')
  await page.evaluate(() => { z.glass.visible = true; z.zoom.sync() })
  await launch.tap()
  assert.ok(await page.evaluate(() => document.querySelector('#lcd-zoom canvas') === z.screen.canvas))
  await resize(320, 568)
  await tap(964, 58)
  await tap(718, 400)
  await tap(516, 235)
  assert.equal((await key())[1], 'Deck')
  const dialog = await state()
  await resize(844, 390)
  await close.tap()
  assert.ok(!await lcd.count())
  await launch.tap()
  assert.equal(await state(), dialog)
  await tap(775, 382)
  assert.ok((await key()).includes('lab'), 'enlarging did not bypass room restrictions')
  await tap(510, 474)
  await page.evaluate(() => z.replay())
  await tap(624, 276)
  assert.deepEqual(await events(), ['paused'])
  await tap(512, 536)
  const sequence = await state()
  const a = await point(480, 453), b = await point(480, 200)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y)
  await page.mouse.up()
  const scrolled = await state()
  assert.notEqual(scrolled, sequence)
  await tap(818, 82)
  assert.ok((await key()).at(-1).includes('stop'))
  const cancel = await state()
  await close.tap()
  await launch.tap()
  assert.ok(await state() === cancel, 'the same stop prompt remained open')
  await tap(340, 482)
  assert.ok(await state() === scrolled, 'dismissing a prompt retained the command list position')
  await page.keyboard.press('e')
  await resize(390, 844)
  await page.keyboard.press('Escape')
  await launch.tap()
  assert.equal(await state(), scrolled, 'swapping viewport and closing preserved scroll')
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type: 'touch' + type, touchPoints })
  const middle = await point(512, 300)
  const pair = x => [1, -1].map((d, i) => ({ id: i + 1, x: middle.x + x * d, y: middle.y }))
  await touch('Start', pair(40))
  await touch('Move', pair(80))
  await touch('End', [])
  assert.ok((await lcd.boundingBox()).width > 650)
  await page.locator('#lcd-zoom button:first-of-type').tap()
  assert.equal(await state(), scrolled)
  const resume = await point(934, 82)
  await page.mouse.move(resume.x, resume.y)
  await page.mouse.down()
  await resize(667, 375)
  await page.mouse.up()
  assert.deepEqual(await events(), ['paused'], 'rotation invalidated the press')
  const after = await point(934, 82)
  await page.mouse.move(after.x, after.y)
  await page.mouse.down()
  await page.evaluate(() => { z.menu.switching = true; z.zoom.sync() })
  await page.mouse.up()
  assert.ok(await page.evaluate(() => !z.zoom.open))
  assert.deepEqual(await events(), ['paused'], 'a room switch invalidated the press')
  assert.deepEqual(await page.evaluate(() => z.sceneEvents), [])
  await page.evaluate(() => { z.zoom.dispose(); z.screen.dispose() })
  assert.deepEqual(errors, [])
  console.log('PASS live LCD, permissions, modal and scroll continuity, pinch, resize, keyboard, no stale tap')
} finally {
  await browser?.close()
  await server.close()
}
