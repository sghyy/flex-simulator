import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenPosition } from './screen-touch.mjs'

const out = process.env.FLEX_MOBILE_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const portrait = { width: 390, height: 844 }
const landscape = { width: 844, height: 390 }
const server = await createServer({
  server: { host: '127.0.0.1', port: 5387, strictPort: true, open: false, watch: null, hmr: false },
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({
    viewport: portrait,
    locale: 'zh-CN',
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 180))
  })
  await page.addInitScript(() => {
    window.mobileEvents = { invalid: 0, locks: 0, secondary: 0, cancelled: 0 }
    document.addEventListener('pointerlockchange', () => window.mobileEvents.locks++)
    document.addEventListener('pointercancel', () => window.mobileEvents.cancelled++, true)
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType !== 'touch' || !e.isTrusted) window.mobileEvents.invalid++
        if (!e.isPrimary) window.mobileEvents.secondary++
      },
      true,
    )
  })
  const cdp = await page.context().newCDPSession(page)
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  const read = (fn, arg) => page.evaluate(fn, arg)
  const frame = () =>
    read(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  const idle = async () => {
    await page.waitForFunction(
      () => !flexDebug.menu.switching && !flexDebug.view.transitioning && !flexDebug.menu.busy,
    )
    await frame()
    assert.equal(
      await read(() => !!(flexDebug.menu.cursor || flexDebug.menu.captured || document.pointerLockElement)),
      false,
    )
  }
  const capture = async (name) => {
    if (!out) return
    await frame()
    await page.screenshot({ path: resolve(out, 'pad-' + name + '.jpg'), quality: 95 })
  }
  const layout = () => read(() => flexDebug.padLayout())
  const pad = () => read(() => flexDebug.pad.state)
  const pose = () => read(() => flexDebug.camera.matrixWorld.toArray())
  const screen = () => read(() => flexDebug.machine.screen.canvas.toDataURL())
  const delta = (a, b) => Math.max(...a.slice(0, 12).map((v, i) => Math.abs(v - b[i])))
  const distance = (a, b) => Math.hypot(a[12] - b[12], a[14] - b[14])
  const atRest = async () => {
    await idle()
    const { id, dx, dy } = await pad()
    assert.deepEqual([id, dx, dy], [undefined, 0, 0], 'thumb must reset on release')
    const still = await pose()
    await frame()
    assert.deepEqual(await pose(), still, 'camera kept moving after release')
  }
  const region = async (title) => {
    const r = await read((t) => flexDebug.hud.regions().find((item) => item.title === t), title)
    assert.ok(r, 'Missing control ' + title)
    return r
  }
  const tap = async ({ x, y }) => {
    await page.touchscreen.tap(x, y)
    await idle()
  }
  const button = async (title) => tap(await region(title))
  const glass = async (u, v) => {
    const hit = await screenPosition(page, u, v)
    assert.ok(hit, 'Display hit unavailable at ' + [u, v])
    return hit
  }
  // Keep stable CDP contact identifiers. A touchEnd naming one contact
  // releases only that thumb, so both release orders are exercised.
  const point = ({ x, y }, id = 1) => ({ x, y, id })
  const touch = (type, ...touchPoints) =>
    cdp.send('Input.dispatchTouchEvent', { type: 'touch' + type, touchPoints })
  const drag = async (start, dx, dy) => {
    await touch('Start', point(start))
    await touch('Move', point({ x: start.x + dx, y: start.y + dy }))
    await touch('End')
    await idle()
  }
  const thumb = async (direction = 1, ...held) => {
    const geo = await layout()
    assert.ok(geo, 'Walking pad hidden during free movement')
    assert.ok(geo.x >= geo.radius && geo.x < page.viewportSize().width / 3)
    assert.ok(geo.y + geo.radius <= page.viewportSize().height && geo.y > page.viewportSize().height / 2)
    await touch('Start', ...held, point(geo))
    const left = point({ x: geo.x + direction * geo.radius * 0.55, y: geo.y })
    await touch('Move', ...held, left)
    await frame()
    assert.ok((await pad()).dx * direction > 0, 'Thumb displacement did not activate the walking pad')
    return left
  }
  async function both(name, leftFirst) {
    const before = await pose()
    const pixels = await screen()
    const { width, height } = page.viewportSize()
    const right = point({ x: width * 0.76, y: height * 0.72 }, 2)
    if (!leftFirst) await touch('Start', right)
    const left = leftFirst ? await thumb() : await thumb(-1, right)
    if (leftFirst) await touch('Start', left, right)
    const turn = { ...right, x: right.x - 26, y: right.y - 8 }
    await touch('Move', left, turn)
    await frame()
    const moving = await pose()
    assert.ok(distance(moving, before) > 0.005, 'Left thumb did not move the operator')
    assert.ok(delta(moving, before) > 0.01, 'Right thumb failed to turn while walking')
    assert.notEqual((await pad()).id, undefined)
    await capture(name + '-walking')
    await touch('End', leftFirst ? left : turn)
    await frame()
    const released = await pose()
    if (leftFirst) {
      assert.equal((await pad()).id, undefined)
      await touch('Move', { ...turn, x: turn.x + 22 })
      await touch('End')
      await frame()
      assert.ok(delta(released, await pose()) > 0.01, 'Releasing the thumb interrupted looking')
      assert.equal(distance(released, await pose()), 0)
    } else {
      assert.notEqual((await pad()).id, undefined)
      await frame()
      assert.ok(distance(released, await pose()) > 0.001, 'Releasing the look finger stopped walking')
      await touch('End')
    }
    await atRest()
    assert.ok(pixels === (await screen()), 'Moving or releasing a thumb activated the screen')
    console.log(name, 'walk + turn, released ' + (leftFirst ? 'left' : 'right') + ' first')
  }
  async function whileWalking(title) {
    const control = point(await region(title), 2)
    const left = await thumb()
    await touch('Start', left, control)
    await touch('End', control)
    await idle()
    assert.equal(await layout(), undefined, title + ' should hide the pad')
    assert.equal((await pad()).id, undefined)
    await touch('End')
    await atRest()
  }
  const rotate = async (size) => {
    await page.setViewportSize(size)
    await page.waitForFunction(
      ({ width, height }) =>
        innerWidth === width &&
        innerHeight === height &&
        Math.abs(flexDebug.camera.aspect - width / height) < 0.001,
      size,
    )
    await idle()
    assert.ok(await read(() => !!document.fullscreenElement))
  }

  await idle()
  assert.ok(await read(() => matchMedia('(pointer: coarse)').matches))
  assert.equal(await layout(), undefined)
  const orbit = await pose()
  await drag({ x: 245, y: 570 }, -38, 20)
  assert.ok(delta(orbit, await pose()) > 0.01, 'Showroom orbit blocked')
  const radius = () => read(() => flexDebug.camera.position.distanceTo(flexDebug.view.controls.target))
  const wide = await radius()
  const a = point({ x: 130, y: 450 })
  const b = point({ x: 260, y: 450 }, 2)
  await touch('Start', a)
  await touch('Start', a, b)
  await touch('Move', { ...a, x: 105 }, { ...b, x: 285 })
  await touch('End')
  await idle()
  assert.ok((await radius()) < wide - 0.05, 'Showroom pinch zoom blocked')
  await button('实验室')
  await button('进入沉浸')
  await page.waitForFunction(() => !!document.fullscreenElement)
  await idle()
  assert.ok(await layout())
  await capture('portrait')
  const initial = await pose()
  const original = await screen()
  const far = await glass(620, 57)
  await drag(far, -34, 6)
  const turned = await pose()
  assert.ok(delta(initial, turned) > 0.01, 'Dragging from a distant screen must turn')
  assert.equal(distance(initial, turned), 0, 'Dragging from a distant screen started an approach')
  await drag({ x: 250, y: 565 }, 34, -6)
  assert.ok(original === (await screen()))
  await tap(await glass(620, 57))
  const reading = await pose()
  assert.ok(distance(initial, reading) > 0.05)
  assert.ok(original === (await screen()), 'Approach replayed tap')
  await tap(await glass(620, 57))
  assert.ok(original !== (await screen()), 'Second tap did not open hardware')
  assert.deepEqual(await pose(), reading)
  await capture('read')
  const padAtGlass = await layout()
  const configuration = await read(() => flexDebug.state)
  await tap(await glass(500, 276))
  await tap(await glass(750, 522))
  assert.equal(await read(() => flexDebug.machine.screen.instrumentStep), 'before')
  assert.equal(await layout(), undefined)
  await capture('wizard')
  await drag(padAtGlass, 30, 0)
  assert.deepEqual(await pose(), reading, 'Walking or panning was possible during installation')
  await tap(await glass(933, 57))
  assert.equal(await read(() => flexDebug.machine.screen.instrumentStep), null)
  assert.deepEqual(await read(() => flexDebug.state), configuration)
  assert.deepEqual(await layout(), padAtGlass)
  await tap({ x: 335, y: 630 })
  await atRest()
  assert.ok(distance(reading, await pose()) > 0.05, 'Tapping outside the screen did not leave reading')
  console.log('Showroom orbit and zoom, distant drag, approach, hardware, locked wizard and return passed')
  await both('portrait', true)
  await thumb()
  await touch('Cancel')
  await atRest()
  await whileWalking('设置')
  await button('关闭设置')
  await thumb()
  await rotate(landscape)
  assert.equal((await pad()).id, undefined, 'Rotation left a thumb active')
  await touch('End')
  await atRest()
  await capture('landscape')
  await both('landscape', false)
  await whileWalking('展厅')
  assert.equal(await read(() => flexDebug.menu.environment), 'show')
  await button('实验室')
  await rotate(portrait)
  assert.ok(await layout())
  await button('退出全屏')
  await page.waitForFunction(() => !document.fullscreenElement)
  await atRest()
  const events = await read(() => window.mobileEvents)
  assert.ok(events.secondary >= 4 && events.cancelled >= 1)
  assert.equal(events.locks + events.invalid, 0)
  assert.deepEqual(errors, [])
  console.log(
    'Mobile emulation',
    browser.version(),
    events,
    'portrait, landscape, cancellation, settings, environment and fullscreen passed',
  )
} finally {
  await browser?.close()
  await server.close()
}
