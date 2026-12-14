import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out = process.env.FLEX_DECK_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5295, watch: null, hmr: false, open: false },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const p = await browser.newPage({ viewport: { width: 1024, height: 600 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/test-display', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body style="margin:0"></body></html>',
    }),
  )
  await p.goto(server.resolvedUrls.local[0] + 'test-display')
  await p.evaluate(async () => {
    const { createScreen } = await import('/src/flex/display/screen.ts')
    const { change } = await import('/src/flex/runtime/assembly.ts')
    const { loadDisplayFonts } = await import('/src/flex/display/displayFonts.ts')
    let state = {}
    const screen = createScreen(() => {})
    const calls = []
    screen.bindDeck({
      assembly: () => state,
      start: ({ position, action, part }) => calls.push([position, action, part]),
    })
    document.body.appendChild(screen.canvas)
    await loadDisplayFonts()
    const fonts = [...document.fonts].filter((face) => face.family === 'Public Sans')
    if (fonts.length !== 3 || fonts.some((face) => face.status !== 'loaded'))
      throw Error('missing display fonts')
    const ctx = screen.canvas.getContext('2d')
    const visible = []
    const buttons = []
    const crosses = []
    const arc = ctx.arc.bind(ctx)
    ctx.arc = (x, y, r, ...rest) => {
      if (r === 16) {
        const matrix = ctx.getTransform()
        if (Math.abs(matrix.b) > 0.3) crosses.push([matrix.e, matrix.f])
      }
      arc(x, y, r, ...rest)
    }
    const fill = ctx.fillText.bind(ctx)
    ctx.fillText = (value, ...args) => {
      visible.push(value)
      if (value === 'Add' || value === '添加') buttons.push(args[1])
      fill(value, ...args)
    }
    window.qa = {
      screen,
      calls,
      visible,
      buttons,
      crosses,
      setPart(slot, part, notify = true) {
        state = change(state, { kind: 'set', slot, part })
        if (notify) screen.refreshDeck()
      },
      choose(name) {
        state = name ? change({}, { kind: 'preset', name }) : {}
        screen.refreshDeck()
      },
    }
  })
  const tap = (x, y) =>
    p.evaluate(
      ([x, y]) => {
        qa.crosses.length = 0
        qa.visible.length = 0
        qa.buttons.length = 0
        qa.screen.tap(x, y)
      },
      [x, y],
    )
  const has = async (title) =>
    assert.ok(await p.evaluate((t) => qa.visible.includes(t), title), title + ' missing')
  const calls = () => p.evaluate(() => qa.calls)
  const centers = () => p.evaluate(() => qa.buttons)
  const setPart = (slot, part, notify = true) =>
    p.evaluate(
      (args) => {
        qa.crosses.length = 0
        qa.setPart(...args)
      },
      [slot, part, notify],
    )
  const preset = (name) =>
    p.evaluate((n) => {
      qa.crosses.length = 0
      qa.choose(n)
    }, name)
  const shot = async (name) => {
    if (out)
      writeFileSync(
        resolve(out, name + '.png'),
        Buffer.from(await p.evaluate(() => qa.screen.canvas.toDataURL().split(',')[1]), 'base64'),
      )
  }
  for (const zh of [false, true]) {
    const suffix = zh ? 'zh' : 'en'
    await p.evaluate((z) => {
      qa.calls.length = 0
      qa.choose('')
      qa.screen.setLanguage(z ? 'zh-CN' : 'en-US')
    }, zh)
    await tap(960, 60)
    await tap(700, 400)
    await has(zh ? '甲板配置' : 'Deck configuration')
    const photo = (name) => shot(name + '-' + suffix)
    const count = async () => (await calls()).length
    const clickRow = (y) => tap(775, y)
    const approve = () => tap(634, 455)
    const cancel = () => tap(389, 455)
    const choose = async (x, y, ...ys) => {
      await tap(x, y)
      for (const cy of ys) await clickRow(cy)
    }
    const cross = async (x, y) => {
      const icons = await p.evaluate(() => qa.crosses)
      const found = icons.find(([cx, cy]) => Math.abs(cx - x) < 25 && Math.abs(cy - y) < 15)
      assert.ok(found, 'Missing × near ' + x + ',' + y + ' in ' + JSON.stringify(icons))
      await tap(...found)
      await has(zh ? '确认移除硬件？' : 'Remove hardware?')
    }
    const lacks = async (...names) => {
      const visible = await p.evaluate(() => qa.visible)
      for (const name of names) assert.ok(!visible.includes(name), 'Unexpected ' + name)
    }
    const latest = async (...call) => assert.deepEqual((await calls()).at(-1), call)
    await photo('deck')
    await tap(796, 63)
    await has(zh ? '甲板配置安装说明' : 'Deck fixture setup instructions')
    await photo('setup')
    await tap(50, 320)
    await tap(354, 402)
    await has(zh ? '添加到 Slot C1' : 'Add to Slot C1')
    await has('Modules')
    await photo('choose')
    await clickRow(332)
    await has(zh ? '垃圾桶' : 'Trash bin')
    await photo('fixtures')
    await tap(35, 290)
    await tap(516, 235)
    await has('Magnetic Block GEN1')
    assert.ok(!(await p.evaluate(() => qa.visible.includes('Modules'))))
    assert.deepEqual(await centers(), [382])
    await photo('center')
    await clickRow(382)
    await latest('A2', 'install', 'magnetic')
    await setPart('A2', 'magnetic')
    await cross(535, 235)
    assert.equal(await count(), 1)
    await photo('remove-magnet')
    await approve()
    await latest('A2', 'remove', 'magnetic')
    await preset('empty')
    await choose(354, 402, 432)
    await has('Temperature Module GEN2')
    await has('Heater-Shaker Module GEN1')
    assert.deepEqual(await centers(), [282, 382, 482])
    await photo('modules')
    await clickRow(482)
    await latest('C1', 'install', 'temperature')
    await setPart('C1', 'temperature')
    await photo('installed')
    await p.evaluate(() => qa.screen.setInstalling(true))
    await tap(354, 402)
    assert.equal(await count(), 3)
    await p.evaluate(() => qa.screen.setInstalling(false))
    await cross(389, 402)
    await photo('remove')
    await cancel()
    assert.equal(await count(), 3)
    await cross(389, 402)
    await tap(816, 136)
    assert.equal(await count(), 3)
    await cross(389, 402)
    await tap(40, 460)
    await tap(340, 402)
    await has(zh ? '确认移除硬件？' : 'Remove hardware?')
    await lacks('Modules', 'Replace', '更换')
    await cancel()
    await cross(389, 402)
    await approve()
    await latest('C1', 'remove', 'temperature')
    await setPart('C1', null)

    await choose(605, 402, 432)
    await photo('right')
    await lacks('Flex Stacker Module GEN1', 'Vacuum Module GEN1')
    assert.deepEqual(await centers(), [256, 340, 424, 508])
    await clickRow(340)
    await latest('C3', 'install', 'shaker')
    await setPart('C3', 'shaker')
    await cross(722, 402)
    await approve()
    await latest('C3', 'remove', 'shaker')
    await setPart('C3', null)
    for (const y of [234, 318]) {
      await choose(354, y, 432)
      await has('Thermocycler Module GEN2')
      await clickRow(340)
      await latest(y === 234 ? 'A1' : 'B1', 'install', 'cycler')
      await setPart('B1', 'cycler')
      await tap(340, y)
      await has(zh ? '确认移除硬件？' : 'Remove hardware?')
      await has('A1 / B1')
      await cancel()
      await cross(397, 245)
      await approve()
      await latest('B1', 'remove', 'cycler')
      await setPart('B1', null)
    }
    await preset('showcase')
    const earlier = await count()
    await choose(354, 234, 432)
    await photo('conflict')
    await lacks('Thermocycler Module GEN2')
    await has('Temperature Module GEN2')
    assert.equal(await p.evaluate(() => qa.screen.dismissDeckDialog()), true)
    assert.equal(await p.evaluate(() => qa.screen.dismissDeckDialog()), false)
    await tap(513, 402)
    await lacks('Magnetic Block GEN1', 'Modules')
    assert.equal(await count(), earlier)
    // A stale modal or double tap cannot commit a destructive change.
    await preset('empty')
    const unchanged = await count()
    await choose(354, 402, 432)
    await setPart('C1', 'rack', false)
    await clickRow(282)
    assert.equal(await count(), unchanged)
    await setPart('C1', 'temperature')
    await setPart('C1', 'shaker', false)
    await tap(389, 402)
    assert.equal(await count(), unchanged)
    await cross(389, 402)
    await setPart('C1', 'magnetic', false)
    await approve()
    assert.equal(await count(), unchanged)
    await setPart('D3', 'magnetic')
    await tap(663, 486)
    await has(zh ? '确认移除硬件？' : 'Remove hardware?')
    await tap(663, 486)
    assert.equal(await count(), unchanged)
    await cancel()

    await preset('empty')
    await choose(605, 234, 432)
    await has('Vacuum Module GEN1')
    await photo('all-modules')
    await clickRow(442)
    await latest('A3', 'install', 'reader')
    await choose(605, 234, 432, 514)
    await latest('A3', 'install', 'vacuum')
    await setPart('A3', 'vacuumTall')
    await photo('vacuum-map')
    await tap(604, 318)
    await lacks('Modules', 'Fixtures')
    await tap(605, 234)
    await has('A3 / A4')
    await approve()
    await latest('A3', 'remove', 'vacuumTall')
    await preset('empty')
    await choose(605, 486, 332, 432)
    await photo('chutes')
    await clickRow(432)
    await latest('D3', 'install', 'chuteCovered')
    await setPart('D3', 'chuteCovered')
    await tap(750, 486)
    await lacks('Modules', 'Fixtures')
    await setPart('D3', 'chute')
    await choose(750, 486, 332, 382)
    await latest('D4', 'install', 'staging')
    await preset('empty')
    await choose(750, 402, 432)
    await photo('outer')
    assert.deepEqual(await centers(), [382])
    await has('Flex Stacker Module GEN1')
    await clickRow(382)
    await latest('C4', 'install', 'stacker')
    await setPart('C3', 'stacker')
    await setPart('B3', 'staging')
    await setPart('D3', 'stackerChuteCovered')
    await photo('linked')
    for (const [y, slot] of [
      [318, 'B3'],
      [402, 'C3'],
    ]) {
      await tap(605, y)
      await has('Modules')
      await lacks('Fixtures')
      await clickRow(382)
      await has('Magnetic Block GEN1')
      await lacks('Fixtures', 'Temperature Module GEN2', 'Replace', '更换')
      assert.deepEqual(await centers(), [382])
      await photo('mag-only')
      await clickRow(382)
      await latest(slot, 'install', 'magnetic')
    }
    await setPart('C3', 'stackerMagnetic')
    await cross(655, 402)
    await has('C3')
    await has('C4')
    await photo('remove-magnet-only')
    await approve()
    await latest('C3', 'remove', 'magnetic')
    await cross(800, 402)
    await approve()
    await latest('C4', 'remove', 'stacker')
    await cross(655, 486)
    await has('D4')
    await has('D3')
    await photo('keep-stacker')
    await approve()
    await latest('D3', 'remove', 'chuteCovered')
    await cross(800, 486)
    await has(zh ? '废料槽盖' : 'Waste chute cover')
    await photo('keep-chute')
    await approve()
    await latest('D4', 'remove', 'stacker')
    await setPart('D3', 'stacker')
    await choose(605, 486, 332)
    await lacks(zh ? '垃圾桶' : 'Trash bin')
    await has('Waste chute')
    await clickRow(382)
    await clickRow(432)
    await latest('D3', 'install', 'chuteCovered')
    await preset('full')
    await photo('full')
    await cross(800, 234)
    await has(zh ? '将移除 3 件' : '3 items will be removed')
    await photo('remove-tower')
    await cancel()
    await preset('empty')
    await setPart('D3', 'stagingMagnetic')
    await setPart('D4', 'rack')
    await setPart('D4+', 'lid')
    await setPart('D3+', 'nest_96_wellplate_2ml_deep')
    await cross(800, 486)
    await has('1–3 / 5')
    await photo('scroll')
    await tap(819, 320)
    await has('3–5 / 5')
    await p.evaluate(() => qa.screen.scroll(-500))
    await has('1–3 / 5')
    await approve()
    await latest('D4', 'remove', 'staging')
    await tap(944, 62)
    await has('Opentrons Flex')
  }
  assert.deepEqual(errors, [])
  console.log(
    'Device display · both languages, filtered menus, linked positions, confirmed removal, scrolling, stale and repeated taps passed',
  )
} finally {
  await browser?.close()
  await server.close()
}
