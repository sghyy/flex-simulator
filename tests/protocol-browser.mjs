import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenTap } from './screen-touch.mjs'

const out = process.env.FLEX_PROTOCOL_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5419, strictPort: true, open: false, watch: null, hmr: false },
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
  await p.goto(server.resolvedUrls.local[0] + '#motion96')
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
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
  assert.equal(await p.evaluate(() => flexDebug.machine.screen.protocolActive), true)
  assert.match((await paint()).join(' '), /没有可显示的协议|No protocols to show/i)
  await capture('empty-list')
  await tap(360, 250)
  assert.equal(await key(), list)
  assert.equal(await p.evaluate(() => flexDebug.machine.screen.canHold(360, 250)), false)

  await tap(850, 540)
  assert.notEqual(await key(), list)
  const current = await key()
  if (current.includes('attach')) await tap(300, 402)
  else {
    await tap(735, 65)
    await tap(712, 402)
  }
  assert.equal(await key(), list)
  await tap(640, 56)
  assert.equal(await p.evaluate(() => flexDebug.machine.screen.protocolActive), false)
  await tap(360, 56)
  assert.equal(await key(), list)
  assert.ok(await p.evaluate(() => {
    const { flex } = flexDebug
    const legacy = 'flex.on-device.flexuniversaldemo.v1'
    return !('protocol' in flexDebug) && !flex.runSession && !flex.engine.reserved &&
      JSON.parse(localStorage.getItem(legacy)).history.length === 1 &&
      JSON.parse(sessionStorage.getItem(legacy)).runId === 'interrupted'
  }))
  assert.deepEqual(errors, [])
  console.log('PASS empty dashboard, protocol list, retained quick transfer preview and isolated legacy caches')
} finally {
  await browser?.close()
  await server.close()
}
