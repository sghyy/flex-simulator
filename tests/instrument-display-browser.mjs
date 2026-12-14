import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out = process.env.FLEX_INSTRUMENT_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5367, watch: null, hmr: false, open: false },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1024, height: 600 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/test-instruments', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body style="margin:0"></body></html>',
    }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'test-instruments')
  await page.evaluate(async (captureBusy) => {
    const { createScreen } = await import('/src/flex/display/screen.ts')
    const { loadDisplayFonts } = await import('/src/flex/display/displayFonts.ts')
    const { instrumentName } = await import('/src/flex/visual/machine.ts')
    await loadDisplayFonts()
    const screen = createScreen(() => {})
    document.body.appendChild(screen.canvas)
    const state = { D3: { part: 'stackerChute', id: 'c' } }
    const trace = []
    const busy = {}
    const textOverflow = []
    const ctx = screen.canvas.getContext('2d')
    const actual = ctx.fillText.bind(ctx)
    const visible = []
    ctx.fillText = (value, x, y, ...rest) => {
      const w = ctx.measureText(value).width
      const left = x - (ctx.textAlign === 'right' ? w : ctx.textAlign === 'center' ? w / 2 : 0)
      if (left < 0 || left + w > 1024 || y < 0 || y > 600) textOverflow.push(value)
      visible.push(value)
      actual(value, x, y, ...rest)
    }
    const repaint = () =>
      screen.setInstruments(
        instrumentName(state.left?.part),
        instrumentName(state.right?.part),
        state.extension ? 'Flex Gripper' : null,
      )
    screen.bindInstruments({
      assembly: () => state,
      async play(action, mount) {
        trace.push(action)
        if (!screen.instrumentStep.startsWith('busy:')) throw Error('not busy')
        screen.tap(900, 522)
        screen.refreshInstruments()
        if (action.startsWith('calibrate')) {
          if (!visible.some((value) => value.includes('C2'))) throw Error('C2 reminder missing')
          if (captureBusy) busy[screen.language + '-' + action] = screen.canvas.toDataURL()
        }
        if (action === 'attach' || action === 'attach96') {
          const part = mount === 'extension' ? 'grip' : action === 'attach96' ? 'head1000' : 'eight1000'
          state[mount] = { part, id: '01020304' }
          repaint()
          return part
        }
        if (action === 'detach') {
          delete state[mount]
          repaint()
        }
        return null
      },
      end: () => trace.push('end'),
    })
    window.qa = { screen, state, trace, textOverflow, visible, busy }
  }, Boolean(out))
  const tap = (x = 900, y = 522) =>
    page.evaluate(
      ([x, y]) => {
        window.qa.visible.length = 0
        window.qa.screen.tap(x, y)
      },
      [x, y],
    )
  const step = () => page.evaluate(() => window.qa.screen.instrumentStep)
  const rendered = () => page.evaluate(() => window.qa.visible.join(' '))
  async function capture(name) {
    if (!out) return
    const uri = await page.evaluate(() => window.qa.screen.canvas.toDataURL())
    writeFileSync(resolve(out, name + '.png'), Buffer.from(uri.split(',')[1], 'base64'))
  }
  await tap(620, 57)
  for (const lang of ['en-US', 'zh-CN']) {
    await page.evaluate((lang) => window.qa.screen.setLanguage(lang), lang)
    const advance = async (prefix, ...steps) => {
      for (const expected of steps) {
        assert.equal(await step(), expected, prefix + ' ' + expected)
        if (expected === 'plate') assert.doesNotMatch(await rendered(), /tighten|拧紧/i)
        if (prefix === 'head' && expected === 'mount')
          assert.match(await rendered(), /four screws|四颗螺丝/i)
        if (prefix === 'head' && expected === 'probe') assert.match(await rendered(), /A1/)
        if (prefix === 'single' && expected === 'probe') assert.match(await rendered(), /backmost|最后方/)
        await capture(lang + '-' + prefix + '-' + expected)
        await tap()
      }
      assert.equal(await step(), null)
    }
    const origin = lang === 'en-US' ? 172 : 276
    const empty = lang === 'en-US' ? 276 : 172
    await tap(500, origin)
    assert.equal(await step(), 'choose')
    await tap(930, 58)
    assert.equal(await step(), 'exit')
    await capture(lang + '-exit')
    await tap(900, 522)
    await advance('single', 'choose', 'before', 'mount', 'attached', 'probe', 'removeProbe', 'calibrated')
    await tap(500, empty)
    await tap(500, 320)
    assert.match(await rendered(), /Detach Flex 8-Channel|卸下 Flex 八通道/)
    await advance(
      'head',
      'choose',
      'before',
      'detach',
      'cleared',
      'carriage',
      'plate',
      'mount',
      'attached',
      'probe',
      'removeChute',
      'removeProbe',
      'returnChute',
      'calibrated',
    )
    await capture(lang + '-dual-detail')
    await tap(500, 276)
    await advance('grip', 'before', 'mount', 'attached', 'frontPin', 'rearPin', 'storePin', 'calibrated')
    await tap(500, 276)
    await capture(lang + '-grip-detail')
    await tap(274, 522)
    await advance('grip-detach', 'before', 'detach', 'detached')
    await tap(500, 172)
    await capture(lang + '-head-detail')
    assert.match(await rendered(), /No calibration data|无校准数据/)
    await tap(750, 522)
    await advance(
      'head-calibration',
      'before',
      'probe',
      'removeChute',
      'removeProbe',
      'returnChute',
      'calibrated',
    )
    await tap(500, 172)
    await tap(274, 522)
    await advance('head-detach', 'before', 'detach', 'takePlate', 'lock', 'detached')
    await tap(500, 172)
    await tap()
    await tap()
    await tap()
    assert.equal(await step(), 'attached')
    await tap(930, 58)
    assert.equal(await step(), 'exit')
    await tap(740, 522)
    assert.equal(await step(), null)
    assert.equal(await page.evaluate(() => window.qa.state.left?.part), 'eight1000')
    await tap(500, 172)
    await tap(274, 522)
    await advance('single-detach', 'before', 'detach', 'detached')
    assert.deepEqual(await page.evaluate(() => Object.keys(window.qa.state)), ['D3'])
  }
  assert.deepEqual(await page.evaluate(() => window.qa.textOverflow), [])
  if (out)
    for (const [name, uri] of Object.entries(await page.evaluate(() => window.qa.busy))) {
      writeFileSync(resolve(out, name + '.png'), Buffer.from(uri.split(',')[1], 'base64'))
    }
  assert.equal(await page.evaluate(() => window.qa.trace.filter((v) => v === 'end').length), 16)
  assert.deepEqual(errors, [])
  console.log('Instrument display passed in English and Chinese, including merged mounts and calibration.')
} finally {
  await browser?.close()
  await server.close()
}
