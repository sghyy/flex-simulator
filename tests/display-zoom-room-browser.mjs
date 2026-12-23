import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenPosition } from './screen-touch.mjs'

const out = process.env.FLEX_ZOOM_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false, watch: null, hmr: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const p = await browser.newPage({ locale: 'zh-CN', isMobile: true, hasTouch: true,
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  const errors = []
  p.on('pageerror', e => errors.push(e.message))
  p.on('console', e => { if (e.type()==='error') errors.push(e.text().slice(0,180)) })
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 150000 })
  const settle = async () => {
    await p.waitForFunction(() => !flexDebug.menu.switching && !flexDebug.view.transitioning)
    await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  const zoom = p.locator('#lcd-expand')
  const panel = p.locator('#lcd-zoom')
  const picture = async name => {
    if (out) await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 93 })
  }
  const read = () => p.evaluate(() => flexDebug.machine.screen.canvas.toDataURL())
  const key = () => p.evaluate(() => JSON.parse(flexDebug.machine.screen.pressKey))
  const pose = () => p.evaluate(() => {
    const {position, quaternion} = flexDebug.camera
    return [...position.toArray(), ...quaternion.toArray()].map(n => +n.toFixed(6))
  })
  const enter = async id => {
    await p.evaluate(room => flexDebug.actions.environment(room), id)
    await settle()
    assert.equal(await p.evaluate(() => flexDebug.menu.environment), id)
  }
  const glass = async (u, v) => {
    const point = await screenPosition(p, u, v)
    assert.ok(point, 'Glass is not visible')
    await p.touchscreen.tap(point.x, point.y)
    await settle()
  }
  const press = async (x, y) => {
    const box = await panel.locator('canvas').boundingBox()
    assert.ok(box)
    await p.touchscreen.tap(box.x + x * box.width / 1024, box.y + y * box.height / 600)
  }
  const close = panel.locator('button:last-of-type')
  await settle()
  await enter('lab')
  assert.ok(!await zoom.isVisible(), 'Distant display does not offer remote access')
  const home = await read()
  await glass(620, 57)
  assert.equal(await read(), home, 'The assistance tap opened a page')
  const standing = await pose()
  console.log('Lab', await p.evaluate(() => flexDebug.guide.reach()))
  await picture('near')
  assert.ok(await zoom.isVisible())
  await zoom.tap()
  await press(620, 57)
  assert.equal((await key())[1], 'Instruments')
  await press(964, 58)
  await press(718, 400)
  assert.equal((await key())[1], 'Deck')
  const deck = await read()
  await picture('portrait')
  await p.setViewportSize({ width: 844, height: 390 })
  await settle()
  await picture('landscape')
  assert.equal(await read(), deck)
  await close.tap()
  await settle()
  assert.deepEqual(await pose(), standing, 'Room retained the operator eye and gaze')
  assert.ok(await p.evaluate(() => !!flexDebug.padLayout()))
  await enter('show')
  await p.evaluate(() => flexDebug.actions.camera(3))
  await settle()
  console.log('Showroom', await p.evaluate(() => flexDebug.guide.reach()))
  await picture('showroom')
  await zoom.tap({ timeout: 4000 })
  assert.equal(await read(), deck)
  await close.tap()
  await enter('lab')
  assert.equal(await read(), deck)
  assert.deepEqual(errors, [])
  console.log('PASS phone, first approach consumes tap, deck and eyes survive resize, joystick returns, shared room screen')
} finally {
  await browser?.close()
  await server.close()
}
