import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenTap } from './screen-touch.mjs'

const out = process.env.FLEX_PROTOCOL_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5419, open: false, watch: null, hmr: false },
})
await server.listen()
let browser, p
const errors = []
const capture = async (name) => {
  if (!out) return
  const lcd = await p.evaluate(() => flexDebug.machine.screen.canvas.toDataURL())
  writeFileSync(resolve(out, name + '.png'), Buffer.from(lcd.split(',')[1], 'base64'))
  await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 92 })
}
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  p = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  p.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 160))
  })
  await p.addInitScript(() => {
    const legacy = 'flex.on-device.flexuniversaldemo.v1'
    const record = {
      title: 'Legacy', runId: 'stale', result: 'stopped', startedAt: 12, endedAt: 34,
      completed: 1, total: 2, elapsedMs: 10,
    }
    localStorage.setItem(legacy, JSON.stringify({ pinned: true, history: [record] }))
    sessionStorage.setItem(legacy, JSON.stringify({ ...record, runId: 'interrupted', error: 'Interrupted' }))
  })
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene' + '#motion96')
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  await p.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  const wait = async (fn) => p.waitForFunction(fn, undefined, { timeout: 65000 })
  const settle = async () =>
    p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))))
  const key = () => p.evaluate(() => flexDebug.machine.screen.pressKey)
  const paint = () =>
    p.evaluate(() => {
      const lcd = flexDebug.machine.screen
      const ctx = lcd.canvas.getContext('2d')
      const text = []
      const draw = ctx.fillText
      ctx.fillText = function (label, ...rest) {
        text.push(label)
        draw.call(this, label, ...rest)
      }
      try {
        lcd.refreshProtocol()
        return text
      } finally {
        ctx.fillText = draw
      }
    })
  const tap = async (x, y) => {
    await screenTap(p, x, y)
    await settle()
  }
  if (await p.evaluate(() => flexDebug.menu.environment === 'show')) await p.keyboard.press('e')
  await wait(
    () => flexDebug.menu.environment === 'lab' && !flexDebug.menu.switching && !flexDebug.view.transitioning,
  )
  await p.keyboard.press('4')
  await wait(() => !flexDebug.view.transitioning && flexDebug.guide.reach().readable)
  await settle()
  const home = await paint()
  assert.doesNotMatch(home.join(' '), /Legacy|Universal Demo|interrupted/i)
  await capture('empty-home')
  await tap(360, 56)
  const list = await key()
  assert.equal(JSON.parse(list)[1], 'Protocols')
  const library = (await paint()).join(' ')
  assert.match(library, /Flex · Universal Lab Demo/)
  assert.doesNotMatch(library, /Legacy|Universal Demo|interrupted/i)
  await capture('local-list')
  await tap(360, 250)
  assert.notEqual(await key(), list)
  const details = (await paint()).join(' ')
  assert.match(details, /Start setup|开始准备/i)
  assert.doesNotMatch(details, /Parameters|参数|Running|运行中/i)
  await capture('local-detail')
  await tap(895, 82)
  assert.match((await paint()).join(' '), /Protocol setup|运行准备/i)
  await capture('local-setup')
  await tap(818, 82)
  await tap(52, 82)
  assert.equal(await key(), list)

  await tap(850, 540)
  assert.equal(await key(), list)
  await tap(640, 56)
  assert.equal(JSON.parse(await key())[1], 'Instruments')
  await tap(360, 56)
  assert.equal(await key(), list)
  assert.equal(await p.evaluate(() => flexDebug.playback.active), false)
  const baseline = await p.evaluate(() => JSON.stringify(flexDebug.state))
  await tap(360, 250)
  await tap(895, 82)
  assert.equal(await p.evaluate(() => flexDebug.playback.onboard.strategy()), 'verify')
  await tap(934, 82)
  await wait(() => flexDebug.playback.onboard.run()?.status === 'waiting')
  const status = () => p.evaluate(() => flexDebug.playback.onboard.run()?.status)
  const modal = (await paint()).join(' ')
  assert.match(modal, /Confirm and resume|确认并继续/)
  assert.match(modal, /Showcase · 展示/)
  assert.equal(await p.evaluate(() => flexDebug.playback.controlsVisible), false)
  assert.equal(await p.evaluate(() => JSON.stringify(flexDebug.state)), baseline)
  await capture('local-waiting')
  const blocked = await key()
  await tap(512, 536)
  assert.equal(await key(), blocked)
  assert.equal(await status(), 'waiting')
  // A slow replay leaves plenty of time for consecutive physical glass gestures on low-spec renderers.
  await p.evaluate(() => flexDebug.playback.current.clock.setSpeed(0.25))
  await tap(512, 494)
  assert.equal(await status(), 'running')
  await tap(624, 276)
  assert.equal(await status(), 'paused')
  await tap(512, 536)
  const sequence = await paint()
  assert.ok(sequence.includes('6') && sequence.includes('7'))
  assert.match(sequence.join(' '), /Pausing for 1\.5 seconds|暂停1\.5s/)
  await capture('local-commands')
  await tap(464, 536)
  await tap(624, 276)
  assert.equal(await status(), 'running')
  await tap(400, 276)
  assert.match((await paint()).join(' '), /Cancel run\?|取消运行？/)
  assert.equal(await status(), 'paused')
  await tap(340, 482)
  assert.equal(await status(), 'paused')
  await tap(400, 276)
  await tap(680, 482)
  await wait(() => !flexDebug.playback.active)
  assert.match((await paint()).join(' '), /Run canceled|运行已取消/)
  await tap(512, 286)
  await capture('local-canceled')
  await tap(240, 450)
  assert.equal(JSON.parse(await key())[1], 'Opentrons Flex')
  assert.match((await paint()).join(' '), /Flex · Universal Lab Demo/)
  assert.equal(await p.evaluate(() => JSON.stringify(flexDebug.state)), baseline)
  // Reopening from the recent list returns to preparation. The default strategy
  // verifies the existing configuration before starting a fresh projection.
  await tap(360, 250)
  await tap(895, 82)
  assert.equal(await p.evaluate(() => flexDebug.playback.onboard.strategy()), 'verify')
  assert.doesNotMatch((await paint()).join(' '), /temporary configuration|临时模拟配置/i)
  await tap(934, 82)
  await wait(() => flexDebug.playback.onboard.run()?.status === 'waiting')
  await tap(512, 494)
  await wait(() => flexDebug.playback.onboard.run()?.status === 'completed')
  await tap(512, 286)
  assert.match((await paint()).join(' '), /Run completed|运行完成/)
  await capture('local-completed')
  await tap(240, 450)
  await wait(() => !flexDebug.playback.active)
  assert.equal(JSON.parse(await key())[1], 'Opentrons Flex')
  assert.equal(await p.evaluate(() => JSON.stringify(flexDebug.state)), baseline)
  assert.ok(await p.evaluate(() => {
    const { device } = flexDebug
    const legacy = 'flex.on-device.flexuniversaldemo.v1'
    return !('protocol' in flexDebug) && !('engine' in device) && !device.busy &&
      JSON.parse(localStorage.getItem(legacy)).history.length === 1 &&
      JSON.parse(sessionStorage.getItem(legacy)).runId === 'interrupted'
  }))
  assert.deepEqual(errors, [])
  console.log('PASS glass setup, wait, sequence, pause, resume, cancel, verify, complete, restore and isolated legacy caches')
} finally {
  await browser?.close()
  await server.close()
}
