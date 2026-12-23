import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenPosition } from './screen-touch.mjs'

const server = await createServer({ server: { host: '127.0.0.1', port: 5399, hmr: false, watch: null } })
await server.listen()
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
const errors = []
async function play(mobile) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    locale: 'zh-CN',
    hasTouch: mobile,
    isMobile: mobile,
  })
  p.on('console', (m) => {
    if (m.type() === 'error' || /GL_INVALID/.test(m.text())) errors.push(m.text().slice(0, 180))
  })
  p.on('pageerror', (e) => errors.push(e.message))
  const d = (fn, a) => p.evaluate(fn, a)
  const state = () => d(() => flexDebug.work.state)
  const wait = async () => {
    await p.waitForFunction(
      () =>
        !flexDebug.view.transitioning &&
        !flexDebug.menu.switching &&
        !flexDebug.menu.busy &&
        !flexDebug.work.state.job &&
        !flexDebug.machine.manual.busy,
    )
    await p.waitForTimeout(120)
  }
  const tap = async ({ x, y }) => (mobile ? p.touchscreen.tap(x, y) : p.mouse.click(x, y))
  const key = async (k) => {
    await p.keyboard.press(k)
    await wait()
  }
  const button = async (label) => {
    const hit = await d((t) => flexDebug.hud.regions().find((r) => r.title === t), label)
    assert.ok(hit, label + ' not visible: ' + (await d(() => flexDebug.hud.regions().map((t) => t.title))))
    await tap(hit)
    await wait()
  }
  const part = async (site) => {
    const target = await d((site) => {
      const { camera, studio, menu, work } = flexDebug
      const q = studio.drawer[site]().project(camera)
      const x = menu.captured ? 0 : q.x,
        y = menu.captured ? 0 : q.y
      return {
        x: ((1 + x) * innerWidth) / 2,
        y: ((1 - y) * innerHeight) / 2,
        hit: work.hit(x, y),
        locked: menu.captured,
      }
    }, site)
    assert.equal(target.hit, site, JSON.stringify(target))
    if (target.locked) {
      await p.mouse.down()
      await p.mouse.up()
    } else await tap(target)
    await wait()
  }
  try {
    await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
    await p.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
    await p.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
    await button('实验室')
    await p.waitForFunction(() => flexDebug.hands.enabled())
    const saved = await d(() => JSON.stringify(flexDebug.state))
    const station = async () => (mobile ? button('工具') : key('t'))
    if (!mobile) {
      await key('v')
      await p.waitForFunction(() => flexDebug.menu.captured)
      const start = await d(() => flexDebug.camera.position.x)
      await p.keyboard.down('a')
      await p.waitForFunction((x) => Math.abs(flexDebug.camera.position.x - x) > 0.1, start)
      await p.keyboard.up('a')
    }
    await station()
    assert.equal((await state()).focus, 'handle')
    assert.equal(await d(() => flexDebug.work.driver.visible), false)
    await part('handle')
    assert.equal((await state()).open, 1)
    assert.equal(await d(() => flexDebug.work.driver.visible), true)
    await part('tray')
    assert.equal((await state()).location, 'hand')
    assert.equal((await state()).open, 0)
    if (mobile) await button('观察')
    else await key('k')
    await p.waitForFunction(() => flexDebug.work.state.lift === 1)
    const pose = await d(() => flexDebug.camera.matrixWorld.toArray())
    if (mobile) {
      const cdp = await p.context().newCDPSession(p)
      const send = (type, x) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{ id: 0, x, y: 432 }] : [] })
      await send('touchStart', 211)
      for (let i = 1; i <= 6; i++) await send('touchMove', 211 + i * 17)
      await send('touchEnd')
    } else
      await d(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: 80, movementY: 10 })))
    await p.waitForTimeout(170)
    assert.ok(Math.abs((await state()).roll) > 0.07)
    assert.deepEqual(await d(() => flexDebug.camera.matrixWorld.toArray()), pose)
    assert.ok(await d(() => flexDebug.hands.arms[1].reachable))
    if (mobile) {
      await p.setViewportSize({ width: 844, height: 390 })
      await p.waitForTimeout(440)
      await button('放低')
    } else await key('k')
    await p.waitForFunction(() => flexDebug.work.state.lift === 0)
    await station()
    await part('pad')
    assert.equal((await state()).location, 'pad')
    assert.equal((await state()).focus, 'screen')
    assert.ok(
      await d(() => {
        const { work, studio } = flexDebug
        const grip = work.driver.localToWorld(work.driver.position.clone().set(0, 133, 0))
        return grip.distanceTo(studio.drawer.pad()) < 0.00001
      }),
    )
    if (mobile) await button('去触屏')
    else await key('4')
    assert.ok(await d(() => flexDebug.guide.reach().readable))
    const before = await d(() => flexDebug.machine.screen.canvas.toDataURL())
    const target = await screenPosition(p, 620, 57)
    assert.ok(target, 'visible hardware tab')
    if (mobile) await tap(target)
    else {
      await d(({ x, y }) => {
        for (let i = 5; i > 0; i--) {
          const at = flexDebug.menu.cursor
          document.dispatchEvent(
            new MouseEvent('mousemove', {
              movementX: Math.round((x - at.x) / i),
              movementY: Math.round((y - at.y) / i),
            }),
          )
        }
      }, target)
      await p.mouse.down()
      await p.mouse.up()
      await p.waitForFunction(() => flexDebug.hands.touching)
    }
    await p.waitForFunction((s) => flexDebug.machine.screen.canvas.toDataURL() !== s, before)
    await p.waitForFunction(() => !flexDebug.hands.touching)
    assert.equal(await d(() => JSON.stringify(flexDebug.state)), saved)
    if (!mobile) {
      await key('4')
      await key('v')
      await p.waitForFunction(() => !flexDebug.menu.captured)
      await p.emulateMedia({ reducedMotion: 'reduce' })
      await d(() =>
        flexDebug.preferences.setGeneral({
          eyeHeight: 185,
          bodyVisible: false,
          operationHints: false,
          actionSounds: false,
        }),
      )
      await button('工具')
      await part('pad')
      assert.equal((await state()).location, 'hand')
      await button('展厅')
      assert.equal((await state()).location, 'pad')
      assert.equal(await d(() => flexDebug.work.driver.visible), false)
      await button('实验室')
      await d(() =>
        flexDebug.preferences.setGeneral({ eyeHeight: 140, bodyVisible: true, operationHints: true }),
      )
      await button('工具')
      await part('pad')
      await key('Escape')
      assert.equal((await state()).location, 'pad')
    }
    assert.equal(await d(() => flexDebug.renderer.getContext().getError()), 0)
    console.log(
      mobile ? 'Touch portrait → landscape' : 'Pointer lock + mouse',
      '· drawer, inspect, mat, display and recovery passed',
    )
  } catch (e) {
    console.log(await state(), await d(() => flexDebug.hud.regions().map((t) => t.title)), errors)
    throw e
  } finally {
    await p.close()
  }
}
try {
  await play(false)
  await play(true)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
