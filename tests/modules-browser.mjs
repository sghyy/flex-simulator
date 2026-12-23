import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import assert from 'node:assert/strict'
import { screenTap } from './screen-touch.mjs'

const server = await createServer({
  server: { host: '127.0.0.1', port: 5261, hmr: false, watch: null, open: false },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text().slice(0, 220))
  })
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 90000 })
  await p.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  // This suite times automatic playback. Physical interactions have a separate test.
  await p.evaluate(() => flexDebug.preferences.setGeneral({ manualActions: false }))
  const d = (fn) => p.evaluate(fn)
  const wait = (fn) => p.waitForFunction(fn, undefined, { timeout: 30000 })
  const tap = (x, y) => screenTap(p, x, y)
  const settled = () =>
    wait(() => !flexDebug.menu.busy && !flexDebug.menu.installation && !flexDebug.view.transitioning)
  const state = () => d(() => flexDebug.state)
  const undo = async () => {
    await d(() => flexDebug.actions.history('undo'))
    await settled()
  }
  const region = async (title) => {
    const hit = await p.evaluate((t) => flexDebug.hud.regions().find((r) => r.title === t), title)
    assert.ok(hit, title)
    await p.mouse.click(hit.x, hit.y)
  }
  const frame = () =>
    d(() => {
      const m = flexDebug.machine
      const tile = (slot) => m.anchors.get(slot).children.find((g) => g.name === 'col1')?.visible
      return [tile('A1'), tile('B1'), m.root.getObjectByName('cover').visible]
    })
  const skip = () => p.keyboard.press('s')
  const cancel = async () => {
    await p.keyboard.press('Escape')
    await settled()
  }
  const select = async (slot, part) => {
    const x = [0, 367, 517, 637][Number(slot[1])]
    const y = [234, 317, 401, 484]['ABCD'.indexOf(slot[0])]
    if (!part) {
      const [a, b] = { A1: [397, 245], C1: [389, 401], B2: [535, 317], C3: [722, 401] }[slot]
      await tap(a, b)
      assert.equal(await d(() => !!flexDebug.menu.installation), false)
      await tap(635, 456)
      return
    }
    await tap(x, y)
    if (slot[1] !== '2') await tap(731, 431)
    const four = slot === 'A1' || slot === 'B1'
    const cy =
      slot[1] === '2'
        ? 382
        : four
          ? { magnetic: 256, cycler: 340, temperature: 508, shaker: 424 }[part]
          : slot.endsWith('3')
            ? { magnetic: 256, temperature: 424, shaker: 340 }[part]
            : { magnetic: 282, temperature: 482, shaker: 382 }[part]
    await tap(755, cy)
  }
  const choose = async (port) => {
    await wait(() => flexDebug.installation.pose?.step === 'choose')
    await region('USB-' + port)
    await settled()
  }
  await d(() => flexDebug.actions.preset('empty'))
  await settled()
  await d(() => flexDebug.actions.environment('lab'))
  await p.keyboard.press('4')
  await tap(926, 60)
  await tap(721, 400)
  assert.deepEqual(await state(), {})
  assert.deepEqual(await frame(), [true, true, true])
  // The passive object never hides its original tile or spawns a USB preview.
  await select('B2', 'magnetic')
  await wait(() => flexDebug.installation.pose?.motion === 'align')
  await region('暂停')
  assert.ok(
    await d(() => flexDebug.machine.anchors.get('B2').children.find((n) => n.name === 'col2').visible),
  )
  assert.ok(!(await d(() => flexDebug.scene.getObjectByName('Installation · USB'))))
  await cancel()
  assert.deepEqual(await state(), {})
  await select('B2', 'magnetic')
  await wait(() => flexDebug.installation.pose?.step === 'align')
  await skip()
  await settled()
  const block = await state()
  assert.equal(block.B2.part, 'magnetic')
  assert.equal(block.B2.usbPort, undefined)
  console.log('Magnetic block retained its plate, no tool or USB prompt')
  // The uncommitted cycler owns two temporary plates plus the rear panel.
  await select('A1', 'cycler')
  await wait(() => flexDebug.installation.pose?.step === 'loosen')
  await skip()
  await wait(() => flexDebug.installation.pose?.step === 'choose')
  assert.deepEqual(await state(), block)
  assert.deepEqual(await frame(), [false, false, false])
  await cancel()
  assert.deepEqual(await state(), block)
  assert.deepEqual(await frame(), [true, true, true])
  await select('B1', 'cycler')
  await wait(() => flexDebug.installation.pose?.step === 'loosen')
  await skip()
  await choose(8)
  const two = await state()
  assert.equal(two.B1.usbPort, 8)
  assert.equal(two.A1, undefined)
  assert.equal(two.B1.part, 'cycler')
  assert.deepEqual(await frame(), [false, false, false])
  await undo()
  assert.deepEqual(await state(), block)
  assert.deepEqual(await frame(), [true, true, true])
  await d(() => flexDebug.actions.history('redo'))
  await settled()
  assert.deepEqual(await state(), two)
  console.log('A1 + B1, rear panel, USB, cancellation and atomic undo passed')
  await select('C3', 'shaker')
  await wait(() => flexDebug.installation.pose?.step === 'loosen')
  await skip()
  await wait(() => flexDebug.installation.pose?.step === 'choose')
  assert.ok(!(await d(() => flexDebug.menu.installation.ports.includes(8))))
  await choose(3)
  const triple = await state()
  assert.equal(triple.C3.usbPort, 3)
  assert.equal(triple.C3.part, 'shaker')
  await select('C3')
  await wait(() => flexDebug.installation.pose?.step === 'plug')
  await cancel()
  assert.deepEqual(await state(), triple)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await select('C1', 'temperature')
  await choose(6)
  const all = await state()
  assert.deepEqual({ ...all, C1: undefined }, { ...triple, C1: undefined })
  assert.equal(all.C1.usbPort, 6)
  await d(() => flexDebug.actions.environment('show'))
  await d(() => flexDebug.actions.file('save'))
  await d(() => flexDebug.actions.environment('lab'))
  assert.deepEqual(await state(), all)
  for (const slot of ['A1', 'C1', 'B2', 'C3']) {
    await select(slot)
    await settled()
    const key = slot === 'A1' ? 'B1' : slot
    assert.equal((await state())[key], undefined)
  }
  assert.deepEqual(await state(), {})
  assert.deepEqual(await frame(), [true, true, true])
  await d(() => flexDebug.actions.environment('show'))
  await d(() => flexDebug.actions.file('load'))
  await settled()
  assert.deepEqual(await state(), all)
  assert.deepEqual(await frame(), [false, false, false])
  assert.deepEqual(errors, [])
  console.log(
    'Four modules, two environments, reverse removal, saved hardware IDs and physical port bindings passed',
  )
} finally {
  await browser?.close()
  await server.close()
}
