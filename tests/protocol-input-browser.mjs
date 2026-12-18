import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenPosition } from './screen-touch.mjs'

const out = process.env.FLEX_INPUT_CAPTURE
const large = process.env.FLEX_INPUT_4K === '1'
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5443, watch: null, open: false, hmr: false },
})
const results = []
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  for (const mobile of large ? [false] : [false, true]) {
    const p = await browser.newPage({
      viewport: mobile
        ? { width: 390, height: 844 }
        : large
          ? { width: 3840, height: 2160 }
          : { width: 1280, height: 800 },
      locale: mobile ? 'en-US' : 'zh-CN',
      reducedMotion: 'reduce',
      deviceScaleFactor: mobile ? 2 : 1,
      isMobile: mobile,
      hasTouch: mobile,
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (e) => {
      if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 200))
    })
    const read = (fn, arg) => p.evaluate(fn, arg)
    const cdp = mobile && (await p.context().newCDPSession(p))
    const idle = async () => {
      await p.waitForFunction(() => !flexDebug.menu.switching && !flexDebug.view.transitioning)
      await read(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))))
    }
    const picture = async (name) => {
      await idle()
      if (out) await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 93 })
      results.push({
        name,
        viewport: p.viewportSize(),
        input: mobile ? 'touch' : (await read(() => flexDebug.menu.captured)) ? 'pointer lock' : 'mouse',
      })
    }
    const pose = () => read(() => flexDebug.camera.matrixWorld.toArray())
    const lcd = () => read(() => flexDebug.machine.screen.canvas.toDataURL())
    const key = () => read(() => flexDebug.machine.screen.pressKey)
    const pixel = async (x, y) => {
      const q = await screenPosition(p, x, y)
      assert.ok(q, 'No physical display hit at ' + [x, y] + ' ' + JSON.stringify(p.viewportSize()))
      return q
    }
    const tap = async (x, y) => {
      const q = await pixel(x, y)
      if (mobile) await p.touchscreen.tap(q.x, q.y)
      else if (large && (await read(() => flexDebug.menu.captured))) {
        await moveCursor(x, y)
        await p.mouse.down()
        await p.mouse.up()
        assert.equal(await read(() => flexDebug.hands.pending), false)
      } else await p.mouse.click(q.x, q.y)
      await idle()
    }
    const point = async (type, position) => {
      if (mobile) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touch' + type,
          touchPoints: type === 'End' || type === 'Cancel' ? [] : [{ id: 1, ...position }],
        })
      } else {
        if (position) await p.mouse.move(position.x, position.y)
        if (type === 'Start') await p.mouse.down()
        else if (type === 'End') await p.mouse.up()
      }
    }
    const drag = async (x1, y1, x2, y2) => {
      const before = await pose()
      await point('Start', await pixel(x1, y1))
      await point('Move', await pixel((x1 + x2) / 2, (y1 + y2) / 2))
      await point('Move', await pixel(x2, y2))
      await point('End')
      await idle()
      assert.deepEqual(await pose(), before, 'screen gesture leaked into camera')
    }
    const moveCursor = async (x, y) =>
      read(
        ({ x, y }) => {
          const pt = flexDebug.menu.cursor
          if (!pt) throw Error('Missing captured pointer')
          const n = Math.ceil(Math.hypot(x - pt.x, y - pt.y) / 60)
          for (let i = n; i > 0; i--)
            document.dispatchEvent(
              new MouseEvent('mousemove', {
                movementX: Math.round((x - pt.x) / i),
                movementY: Math.round((y - pt.y) / i),
              }),
            )
        },
        await pixel(x, y),
      )
    const clickControl = async (title) => {
      const q = await read((title) => flexDebug.hud.regions().find((r) => r.title === title), title)
      assert.ok(q, title)
      await p.mouse.click(q.x, q.y)
      await idle()
    }
    const prefix = mobile ? 'portrait' : 'desktop'
    await p.goto(server.resolvedUrls.local[0])
    await p.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
    await read(() => flexDebug.actions.environment('lab'))
    await idle()
    if (large) {
      await clickControl('设置')
      await clickControl('身体与提示')
      await clickControl('第一人称身体 关闭')
      assert.equal(await read(() => flexDebug.preferences.getEffectiveSettings().general.bodyVisible), false)
      await picture('4k-no-body')
      await clickControl('关闭设置')
    } else if (!mobile) {
      await clickControl('设置')
      await clickControl('协议运行 仿真校验')
      assert.equal(
        await read(() => flexDebug.preferences.getEffectiveSettings().general.runStrategy),
        'verify',
      )
      await picture('desktop-settings')
      await clickControl('协议运行 模拟替换')
      await clickControl('配置比较')
      await picture('desktop-comparison')
      await clickControl('关闭配置比较')
      await clickControl('关闭设置')
    }
    if (large) {
      await p.keyboard.press('v')
      await p.waitForFunction(() => flexDebug.menu.captured)
    }
    await p.keyboard.press('4')
    await idle()
    assert.ok(await read(() => flexDebug.guide.reach().readable))
    await tap(360, 56)
    assert.ok(await read(() => flexDebug.machine.screen.protocolActive))
    const empty = await key()
    await tap(360, 250)
    assert.equal(await key(), empty)
    await read(async () => {
      const { createProtocolRun } = await import('/src/flex/runner/protocolRun.ts')
      const { source } = await import('/tests/fixtures/protocol.mjs')
      const { flex, machine, preferences, actions } = flexDebug
      window.testProtocol = createProtocolRun(flex, source, {
        zh: () => machine.screen.language === 'zh-CN',
        strategy: () => preferences.getEffectiveSettings().general.runStrategy,
        refresh: () => machine.screen.refreshProtocol(),
        canUndo: actions.canUndoSetup,
        undo: actions.undoSetup,
      })
      machine.screen.bindProtocol(window.testProtocol)
    })
    await idle()
    if (large) {
      await picture('4k-protocols')
      await tap(360, 250)
      await picture('4k-overview')
    } else {
      const list = await key()
      await drag(290, 253, 315, 408)
      assert.equal(await key(), list)
      if (mobile) {
        await point('Start', await pixel(284, 254))
        await point('Cancel')
        await p.waitForTimeout(1040)
        assert.equal(await key(), list)
      }
      // A held card must open while still down. The release cannot select the item behind the popup.
      await point('Start', await pixel(389, 253))
      await p.waitForFunction((k) => flexDebug.machine.screen.pressKey !== k, list, { timeout: 4000 })
      const menu = await key()
      await point('End')
      await idle()
      assert.equal(await key(), menu)
      await picture(prefix + '-hold')
      await tap(491, 300)
      assert.ok(await read(() => window.testProtocol.read().pinned))
      await picture(prefix + '-pin')
      await tap(154, 249)
      const summary = await key()
      await picture(prefix + '-overview')
      await drag(800, 345, 251, 340)
      assert.notEqual(await key(), summary)
      await drag(251, 340, 804, 344)
      assert.equal(await key(), summary)
      console.log(prefix + ' physical card, long press, pin, summary, horizontal tabs passed')
    }
    // The live session owns hardware. It must not take the operator's movement
    // controls, even in the middle of a timed command.
    await tap(891, 82)
    await tap(880, 62)
    await p.waitForFunction(() => !window.testProtocol.read().busy)
    if (large) await picture('4k-preparation')
    await tap(650, 65)
    await tap(680, 500)
    await p.waitForFunction(() => !window.testProtocol.read().busy)
    assert.ok(await read(() => window.testProtocol.read().ready))
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await tap(934, 82)
    await tap(680, 500)
    await tap(680, 500)
    await p.waitForFunction(() => flexDebug.actions.protocolActive && flexDebug.menu.busy)
    const start = await pose()
    if (mobile) {
      const pad = await read(() => flexDebug.padLayout())
      assert.ok(pad, 'walking pad missing during a command')
      await point('Start', { x: pad.x, y: pad.y })
      await point('Move', { x: pad.x, y: pad.y + pad.radius * 0.9 })
    } else await p.keyboard.down('s')
    await p.waitForFunction((z) => flexDebug.camera.position.z > z + 0.035, start[14], { timeout: 4000 })
    if (mobile) await point('End')
    else await p.keyboard.up('s')
    await idle()
    assert.ok((await pose())[14] > start[14] + 0.03)
    await picture(prefix + '-live-walk')
    assert.ok(
      await read(() => {
        const { actions, menu, flex } = flexDebug
        const door = menu.open
        actions.door()
        actions.tray({ mode: 'list' })
        actions.config('left')
        return flex.engine.reserved && menu.open === door && !menu.tray && !menu.selected
      }),
    )
    if (large) {
      await p.keyboard.press('4')
      await idle()
    } else if (!(await read(() => flexDebug.guide.reach().readable))) await tap(512, 300)
    await tap(624, 276)
    assert.equal(await read(() => window.testProtocol.read().phase), 'paused')
    await picture(prefix + '-live-pause')
    await tap(400, 276)
    if (large) await picture('4k-cancel')
    await tap(680, 500)
    await p.waitForFunction(() => window.testProtocol.read().phase === 'stopped')
    if (large) await picture('4k-canceled')
    await tap(512, 300)
    const tips = await read(() => window.testProtocol.read().hasTips)
    await tap(120, 450)
    if (tips) await tap(680, 500)
    assert.equal(await read(() => flexDebug.machine.screen.protocolActive), false)
    await picture(prefix + '-live-recent')
    await tap(168, 272)
    assert.ok(await read(() => flexDebug.machine.screen.protocolActive))
    if (large) {
      assert.equal(await read(() => flexDebug.preferences.getEffectiveSettings().general.bodyVisible), false)
      assert.deepEqual(errors, [])
      await p.close()
      console.log('PASS 3840×2160, body disabled, pointer lock, setup, walk, pause, cancel, recent')
      continue
    }
    await tap(52, 82)
    await tap(145, 56)
    await p.emulateMedia({ reducedMotion: 'reduce' })
    console.log(prefix + ' real playback, walk, pause, hardware interlock, cancel, recent restart passed')

    // Only the protocol host is replaced. Fixed ticks and IDs allow us to
    // force the awkward race between pointer down and the delayed hand contact.
    await read(() => {
      const { machine } = flexDebug
      const protocol = window.testProtocol
      const data = {
        ...protocol.read(),
        history: [
          { runId: 'latest', title: 'Latest', endedAt: Date.now(), result: 'completed' },
          { runId: 'earlier', title: 'Earlier', endedAt: Date.now() - 1000, result: 'failed' },
        ],
        steps: Array.from({ length: 30 }, (_, i) => ({ key: 'row' + i, label: 'Playback cue ' + (i + 1) })),
      }
      window.events = []
      window.showState = (patch) => {
        Object.assign(data, patch)
        machine.screen.refreshProtocol()
      }
      machine.screen.bindProtocol({
        read: () => data,
        act: ({ type }) => {
          window.events.push(type)
          if (type === 'pause') window.showState({ phase: 'paused' })
          if (type === 'resume') window.showState({ phase: 'running' })
        },
      })
    })
    const state = (patch) => read((patch) => window.showState(patch), patch)
    const events = () => read(() => window.events)
    await picture(prefix + '-recent')
    await tap(273, 309)
    assert.ok(await read(() => flexDebug.machine.screen.protocolActive))
    await state({ phase: 'running', runId: 'one', index: 1 })
    await point('Start', await pixel(620, 276))
    await state({ runId: 'two' })
    await point('End')
    assert.deepEqual(await events(), [], 'stale down fired after run ID changed')
    await point('Start', await pixel(620, 276))
    await state({ elapsedMs: 2000, index: 2 })
    await point('End')
    assert.deepEqual(await events(), ['pause'], 'a normal clock tick discarded an intended pause')
    const base = await key()
    await drag(724, 276, 210, 280)
    const slide = await key()
    assert.notEqual(slide, base)
    const before = await lcd()
    await drag(476, 400, 481, 208)
    assert.notEqual(before, await lcd())
    assert.equal(await key(), slide)
    assert.deepEqual(await events(), ['pause'])
    await picture(prefix + '-steps')
    await tap(464, 536)
    assert.equal(await key(), base)
    await state({ phase: 'waiting' })
    await tap(624, 276)
    assert.deepEqual(await events(), ['pause', 'resume'])
    if (mobile) {
      await p.setViewportSize({ width: 844, height: 390 })
      await idle()
      if (!(await read(() => flexDebug.guide.reach().readable))) {
        await tap(510, 304)
        assert.ok(await read(() => flexDebug.guide.reach().readable))
      }
      await drag(705, 303, 217, 305)
      await picture('landscape-steps')
      await tap(464, 536)
      await tap(624, 276)
      assert.deepEqual(await events(), ['pause', 'resume', 'pause'])
      await picture('landscape-paused')
      assert.equal(await read(() => !!document.pointerLockElement), false)
    } else {
      await p.emulateMedia({ reducedMotion: 'no-preference' })
      await p.keyboard.press('1')
      await idle()
      await p.keyboard.press('v')
      await p.waitForFunction(() => flexDebug.menu.captured)
      await p.keyboard.press('4')
      await idle()
      const standing = await pose()
      const first = await key()
      await moveCursor(690, 272)
      await p.mouse.down()
      await moveCursor(243, 272)
      await p.mouse.up()
      await idle()
      assert.notEqual(await key(), first)
      assert.deepEqual(await pose(), standing)
      assert.deepEqual(await events(), ['pause', 'resume'])
      await picture('captured-swipe')
      await moveCursor(241, 276)
      await p.mouse.down()
      await moveCursor(673, 276)
      await p.mouse.up()
      await idle()
      assert.equal(await key(), first)
      await moveCursor(624, 276)
      await p.mouse.down()
      await p.mouse.up()
      await read(() => {
        if (!flexDebug.hands.pending) throw Error('No pending hand contact')
        window.showState({ phase: 'paused' })
      })
      await p.waitForFunction(() => !flexDebug.hands.pending)
      assert.deepEqual(
        await events(),
        ['pause', 'resume'],
        'outdated hand contact reached a different button',
      )
      await moveCursor(624, 276)
      await p.mouse.down()
      await p.mouse.up()
      await p.waitForFunction(() => window.events.length === 3, undefined, { timeout: 6000 })
      assert.deepEqual(await events(), ['pause', 'resume', 'resume'])
      await picture('captured-contact')
      await p.keyboard.press('Escape')
      await p.waitForFunction(() => !flexDebug.menu.captured)
    }
    assert.deepEqual(errors, [])
    await p.close()
    console.log(prefix + ' ID guard, elapsed ticks, slide, vertical scroll and wait controls passed')
  }
  if (out)
    writeFileSync(
      resolve(out, 'input.json'),
      JSON.stringify(
        {
          source: large
            ? '4K live run. Pointer lock with the first-person body disabled.'
            : 'Physical LCD input. Live catalog, setup, playback, walking, cancel and restart. Files with -live- use the actual session. Subsequent stale-event, slide and pointer-lock tests use deterministic display fixtures.',
          browser: browser.version(),
          results,
        },
        null,
        2,
      ),
    )
} finally {
  await browser?.close()
  await server.close()
}
