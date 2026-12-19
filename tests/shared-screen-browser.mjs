import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 5436, open: false, watch: null, hmr: false } })
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1024, height: 600 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.clock.install()
  await page.route('**/test-screen', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await page.goto(server.resolvedUrls.local[0] + 'test-screen')
  await page.evaluate(async () => {
    const { createScreen } = await import('/src/flex/display/screen.ts')
    const { loadDisplayFonts } = await import('/src/flex/display/displayFonts.ts')
    await loadDisplayFonts()
    localStorage.setItem('flex-simulator.odd.v1', JSON.stringify({ sleep: 3 }))
    const lcd = createScreen()
    document.body.appendChild(lcd.canvas)
    const assembly = { left: { part: 'eight50', id: 'existing' } }
    const calls = []
    lcd.syncAssembly(assembly)
    lcd.bindInstruments({ assembly: () => assembly, canStart: () => { calls.push('wizard'); return true } })
    lcd.bindDeck({ assembly: () => assembly, start: () => calls.push('edit') })
    lcd.setModuleControls({
      rows: () => [{ id: 'a', slot: 'B1', part: 'cycler', open: false }],
      toggle: id => calls.push(id),
    })
    lcd.bindDisplay({ busy: () => false, doorClosed: () => true, lights: () => false,
      leds: on => calls.push(on), home: async () => calls.push('home') })
    window.lcd = lcd
    window.calls = calls
    window.key = () => JSON.parse(lcd.pressKey)
    window.room = show => {
      const frame = lcd.canvas.toDataURL()
      const old = lcd.pressKey
      lcd.setShowroom(show)
      if (lcd.canvas.toDataURL() !== frame) throw Error('Environment replaced the current frame')
      if (lcd.pressKey === old) throw Error('Prior gesture still accepted')
      return old
    }
  })
  const key = () => page.evaluate(() => key())
  const tap = (x, y) => page.evaluate(([x, y]) => lcd.tap(x, y), [x, y])
  await tap(620, 57)
  await tap(510, 172)
  assert.equal((await key())[1], 'Left')
  await page.evaluate(() => {
    const old = room(true)
    room(false)
    lcd.tap(288, 518, false, old)
    room(true)
  })
  assert.deepEqual(await page.evaluate(() => calls), [true])
  for (const x of [288, 744]) {
    await tap(x, 518)
    assert.ok((await key()).includes('lab'))
    await tap(510, 474)
  }
  await tap(51, 65)
  await tap(510, 276)
  assert.ok((await key()).includes('lab'))
  await tap(510, 474)
  await tap(510, 517)
  assert.equal((await key())[1], 'Modules')
  await tap(810, 168)
  assert.ok((await key()).includes('lab'))
  await tap(510, 474)
  await tap(51, 65)
  await tap(964, 58)
  await tap(718, 104)
  assert.ok((await key()).includes('lab'))
  await tap(510, 474)
  await tap(718, 400)
  await tap(516, 235)
  await tap(775, 382)
  assert.ok((await key()).includes('lab'))
  assert.deepEqual(await page.evaluate(() => calls), [true])
  await tap(510, 474)
  await tap(516, 235)
  await page.evaluate(() => room(false))
  await tap(775, 382)
  assert.deepEqual(await page.evaluate(() => calls), [true, 'edit'])

  // Room changes neither reset the inactivity timeout nor wake a sleeping panel.
  await page.clock.fastForward(140000)
  await page.evaluate(() => room(true))
  await page.clock.fastForward(45000)
  assert.ok((await key()).includes('sleep'))
  await page.evaluate(() => room(false))
  await tap(937, 60)
  assert.equal((await key())[1], 'Deck')
  assert.ok(!(await key()).includes('sleep'))

  await page.evaluate(() => {
    const run = { id: 'abc', status: 'running', step: 12, total: 99, elapsedMs: 3300, title: 'Empty demo',
      actionAt: step => ({ en: 'Step ' + step, label: '步骤 ' + step }) }
    const port = { list: () => [], run: () => run, toggle() {
      calls.push('toggle')
      run.status = run.status === 'running' ? 'paused' : 'running'
    } }
    lcd.bindPlayback(port)
    const old = room(true)
    lcd.tap(624, 276, false, old)
    lcd.tap(624, 276)
    lcd.swipe(-101)
    lcd.scroll(800)
    const frame = lcd.canvas.toDataURL()
    room(false)
    lcd.refreshProtocol()
    if (lcd.canvas.toDataURL() !== frame) throw Error('Lost playback page or scroll position')
    room(true)
    lcd.tap(818, 82)
    room(false)
  })
  assert.ok((await key()).at(-1).includes('stop'))
  assert.deepEqual(await page.evaluate(() => calls), [true, 'edit', 'toggle'])
  await page.clock.fastForward(195000)
  assert.ok(!(await key()).includes('sleep'))
  await tap(340, 482)
  await page.evaluate(() => {
    const old = lcd.pressKey
    lcd.bindPlayback()
    lcd.tap(937, 60, false, old)
    if (key()[1] !== 'Deck') throw Error('Stale finger reached underlying page')
    lcd.dispose()
  })
  assert.deepEqual(errors, [])
  console.log('PASS shared LCD, live permissions, stale gestures, deck dialog, sleep and playback continuity')
} finally {
  await browser?.close()
  await server.close()
}
