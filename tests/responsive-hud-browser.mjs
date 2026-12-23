import { networkOnly } from './support/network-only.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

// Rotate without reopening the panel. A stale canvas transform can look
// correct while sending the very next tap to a neighbouring control.
const server = await createServer({ server: { host: '127.0.0.1', port: 0, watch: null, hmr: false, open: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const portrait = { width: 390, height: 844 }
  const landscape = { width: 844, height: 390 }
  const page = await browser.newPage({
    viewport: portrait, locale: 'zh-CN', hasTouch: true, isMobile: true, reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await networkOnly(page)
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 150000 })
  await page.evaluate(() => flexDebug.playback.library.ready)
  const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const read = async () => {
    await frame()
    const { width, height } = page.viewportSize()
    const controls = await page.evaluate(() => {
      const { hud } = flexDebug
      return hud.regions().map(r => ({ ...r, hit: hud.hit(r.x, r.y)?.title }))
    })
    for (const { x, y, title, hit } of controls) {
      assert.ok(x >= 0 && x < width && y >= 0 && y < height, 'Off screen: ' + title)
      assert.equal(hit, title, 'Obscured: ' + title)
    }
    return new Map(controls.map(button => [button.title, button]))
  }
  const tap = async title => {
    const control = (await read()).get(title)
    assert.ok(control, 'Missing ' + title)
    await page.touchscreen.tap(control.x, control.y)
  }
  const resize = async ({ width, height }) => {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(([w,h]) => innerWidth === w && innerHeight === h, [width,height])
    return read()
  }
  assert.deepEqual(await page.evaluate(()=>[document.documentElement.lang,flexDebug.machine.screen.language]),['en-US','en-US'])
  await page.locator('#fps').waitFor({state:'visible'})
  await tap('Settings')
  await tap('FPS meter Off')
  assert.equal(await page.evaluate(()=>flexDebug.preferences.getSettings().general.showFps),false)
  await tap('Close settings')
  await frame()
  assert.equal(await page.locator('#fps').isVisible(),false)
  await tap('Settings')
  await tap('FPS meter On')
  await tap('Compare')
  await tap('Close comparison')
  const vertical = await read()
  assert.ok(vertical.get('Save settings').y - vertical.get('Close settings').y > 490)
  const horizontal = await resize(landscape)
  assert.ok(horizontal.get('Save settings').x - horizontal.get('Close settings').x > 260)
  for (const tab of ['Camera', 'Walk', 'Body & cues', 'Actions & sound', 'Graphics',
    'Workbench', 'Replay', 'About', 'General']) await tap(tab)
  await tap('Close settings')
  await tap('Setup')
  const setup = await read()
  assert.ok(setup.get('Save').x > setup.get('Close setup').x)
  await resize(portrait)
  await tap('Close setup')
  await tap('Library')
  await tap('Flex · Universal Lab Demo')
  await resize({ width: 320, height: 568 })
  await tap('Simulate setup')
  await page.waitForFunction(() => flexDebug.playback.current && !flexDebug.playback.loading)
  await tap('Timeline')
  await resize(landscape)
  await tap('Close timeline')
  await tap('Playback controls')
  await resize(portrait)
  await tap('Close controls')
  await tap('Exit replay')
  await page.waitForFunction(() => !flexDebug.playback.current)
  assert.deepEqual(errors, [])
  console.log('HUD touch and rotation passed')
} finally {
  await browser?.close()
  await server.close()
}
