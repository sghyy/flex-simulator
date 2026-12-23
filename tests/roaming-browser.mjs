import assert from 'node:assert/strict'
import { screenTap, screenPosition } from './screen-touch.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({
  server: { host: '127.0.0.1', port: 5341, open: false, hmr: false, watch: null },
})
await server.listen()
const out = process.env.FLEX_MODES_CAPTURE
if (out) mkdirSync(out, { recursive: true })
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const p = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 800 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 150))
  })
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  await p.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  const read = (fn, arg) => p.evaluate(fn, arg)
  const idle = async () => {
    await p.waitForFunction(
      () => !flexDebug.menu.switching && !flexDebug.menu.busy && !flexDebug.view.transitioning,
    )
    await read(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
  }
  const key = async (k) => {
    await p.keyboard.press(k)
    await idle()
  }
  const titles = () => read(() => flexDebug.hud.regions().map((r) => r.title))
  const click = async (label) => {
    const r = await read((t) => flexDebug.hud.regions().find((v) => v.title === t), label)
    assert.ok(r, label + ' missing from ' + (await titles()).join(', '))
    await p.mouse.click(r.x, r.y)
    await idle()
  }
  const shot = async (name) => {
    if (!out) return
    if (!(await read(() => flexDebug.menu.captured))) await p.mouse.move(4, 4)
    await p.waitForTimeout(260)
    await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 95 })
  }
  const pose = () => read(() => flexDebug.camera.matrixWorld.toArray())
  const lens = () => read(() => flexDebug.camera.zoom)
  const prefs = () => read(() => flexDebug.preferences.getSettings().general)
  const close = (actual, expected, eps = 1e-6) =>
    assert.ok(Math.abs(actual - expected) < eps, actual + ' vs ' + expected)
  const delta = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
  const drag = async () => {
    await p.mouse.move(303, 362)
    await p.mouse.down()
    await p.mouse.move(480, 395, { steps: 2 })
    await p.mouse.up()
  }
  await click('设置')
  await click('相机')
  await shot('orbit-settings')
  await click('旋转速度 +25%')
  await click('缩放速度 −5%')
  await click('松手阻尼 沉稳')
  await click('关闭设置')
  await drag()
  const released = await pose()
  await idle()
  const landed = await pose()
  const inertia = delta(released, landed)
  assert.ok(inertia > 0.001, 'Orbit ended before release')
  const n = await read(() => flexDebug.frames)
  await p.waitForTimeout(360)
  assert.equal(await read(() => flexDebug.frames), n)
  await click('设置')
  await click('相机')
  await click('松手阻尼 关闭')
  await click('关闭设置')
  await drag()
  await idle()
  const stop = await pose()
  await p.waitForTimeout(220)
  assert.deepEqual(await pose(), stop)
  console.log('Orbit', { inertia, prefs: await prefs() })
  await key('1')
  await key('e')
  assert.equal(await lens(), 0.64)
  assert.equal(await read(() => flexDebug.graphics.getEffectiveSettings().dof), false)
  await shot('lab-wide')
  await click('设置')
  await click('相机')
  await shot('walk-settings')
  await click('视线高度 +5 cm')
  close((await pose())[13], 0.567)
  await click('转头灵敏度 −5%')
  await click('步行速度 +25%')
  await click('步行晃动 关闭')
  await click('鼠标转头 按住拖动')
  await click('保存设置')
  const modified = await prefs()
  assert.equal(modified.orbitRotation, 125)
  assert.equal(modified.orbitZoom, 95)
  assert.equal(modified.walkSpeed, 125)
  assert.equal(modified.lookSpeed, 95)
  await click('还原默认')
  await click('读取设置')
  assert.deepEqual(await prefs(), modified)
  await click('关闭设置')
  await p.mouse.click(205, 413)
  await idle()
  assert.equal(await read(() => flexDebug.menu.captured), false)
  const walk = async () => {
    const before = await pose()
    await p.keyboard.down('d')
    const ys = await read(async () => {
      const values = []
      for (let i = 0; i < 7; i++) {
        await new Promise((r) => requestAnimationFrame(r))
        values.push(flexDebug.camera.position.y)
      }
      return values
    })
    await p.keyboard.up('d')
    await idle()
    const end = await pose()
    assert.ok(end[12] > before[12] + 0.025)
    close(end[13], before[13])
    return Math.max(...ys.map((y) => Math.abs(y - before[13])))
  }
  close(await walk(), 0)
  await click('设置')
  await click('相机')
  await click('还原默认')
  await click('关闭设置')
  await key('1')
  close((await pose())[13], 0.517)
  const peak = await walk()
  assert.ok(peak > 0.0005 && peak <= 0.003501)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await key('1')
  close(await walk(), 0)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await key('1')
  const front = await pose()
  await p.mouse.move(285, 430)
  await p.mouse.wheel(0, 756)
  await p.waitForTimeout(180)
  assert.deepEqual(await pose(), front)
  const lock = async (target) =>
    p.waitForFunction(
      (on) => !!document.pointerLockElement === on && flexDebug.menu.captured === on,
      target,
      { timeout: 4200 },
    )
  await p.mouse.click(285, 430)
  await lock(true)
  await shot('reticle')
  await p.mouse.move(365, 422, { steps: 3 })
  await idle()
  const turned = await pose()
  assert.ok(delta(turned, front) > 0.01, 'Mouse must turn the view')
  assert.deepEqual(turned.slice(12), front.slice(12))
  await shot('lab-side')
  await p.keyboard.press('Escape')
  await lock(false)
  await key('1')
  const canvas = () => read(() => flexDebug.machine.screen.canvas.toDataURL())
  await key('1')
  await key('v')
  await lock(true)
  assert.equal(await read(() => flexDebug.hands.ready), true)
  await key('k')
  await p.waitForTimeout(700)
  await shot('both-hands')
  await key('k')
  await read(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: 800, movementY: -250 })))
  await idle()
  close(delta(await pose(), front), 0)
  await key('Tab')
  await lock(true)
  assert.equal(await read(() => flexDebug.menu.settingsPage), 'camera')
  await shot('immersive-settings')
  await key('Tab')
  await lock(true)
  assert.equal(await read(() => flexDebug.menu.settingsPage), null)
  await key('4')
  await lock(true)
  assert.equal(await read(() => flexDebug.guide.reach().readable), true)
  close((await pose())[13], front[13])
  const readView = await pose()
  const pixel = await screenPosition(p, 620, 57)
  assert.ok(pixel)
  const moveTo = async ({ x, y }) => {
    await read(
      ({ x, y }) => {
        const pt = flexDebug.menu.cursor
        if (!pt) throw Error('Missing virtual point')
        const n = Math.ceil(Math.hypot(x - pt.x, y - pt.y) / 70)
        for (let i = n; i > 0; i--)
          document.dispatchEvent(
            new MouseEvent('mousemove', {
              movementX: Math.round((x - pt.x) / i),
              movementY: Math.round((y - pt.y) / i),
            }),
          )
      },
      { x, y },
    )
    await idle()
  }
  await moveTo(pixel)
  close(delta(await pose(), readView), 0)
  const beforeTap = await canvas()
  await p.mouse.down()
  await p.mouse.up()
  await p.waitForFunction(() => flexDebug.hands.error !== undefined)
  await p.waitForFunction(() => !flexDebug.hands.touching)
  await idle()
  assert.ok(await read(() => flexDebug.hands.error < 0.0001))
  assert.ok(beforeTap !== (await canvas()), 'Hand must operate the hardware tab')
  await lock(true)
  await shot('imm-read')
  // Issue the next tap during withdrawal, with the frame clock held at
  // the exact start of its approach. Inspect the previous rendered wrist.
  const repeat = await read(() => {
    const hands = flexDebug.hands,
      wrist = hands.root.getObjectByName('Right wrist')
    let commits = 0
    const count = () => {
      commits++
    }
    const jumps = []
    for (const elapsed of [385, 544, 750]) {
      hands.tap(280, 110, count)
      hands.tick(performance.now() + elapsed, true)
      const a = wrist.getWorldPosition(wrist.position.clone()),
        q = wrist.getWorldQuaternion(wrist.quaternion.clone())
      hands.tap(820, 465, count)
      hands.tick(0, true)
      jumps.push(
        a.distanceTo(wrist.getWorldPosition(wrist.position.clone())),
        q.angleTo(wrist.getWorldQuaternion(wrist.quaternion.clone())),
      )
      hands.tick(performance.now() + 369, true)
      hands.tick(performance.now() + 900, true)
    }
    return { jumps, commits, error: hands.error }
  })
  assert.equal(repeat.commits, 6)
  assert.ok(Math.max(...repeat.jumps) < 1e-6 && repeat.error < 0.0001, 'Glove jumped between taps')
  await p.mouse.click(300, 335, { button: 'right' })
  await lock(true)
  assert.ok(await read(() => !flexDebug.menu.cursor))
  await key('4')
  await lock(true)
  close(delta(await pose(), front), 0)
  await key('v')
  await lock(false)
  await read(() => {
    const { camera, view, menu } = flexDebug
    const eye = camera.position.clone().set(0.23, view.eyeHeight, 2.05)
    const target = flexDebug.machine.screenPoint(512, 300)
    view.standAt(eye, target, true)
    menu.index = -1
  })
  await idle()
  const atDistance = await pose()
  const farPoint = await screenPosition(p, 512, 300)
  assert.ok(farPoint)
  const content = await canvas()
  await p.mouse.click(farPoint.x, farPoint.y)
  await idle()
  assert.equal(await read(() => flexDebug.menu.message.includes('距离太远')), true)
  await shot('too-far')
  close(delta(await pose(), atDistance), 0)
  assert.ok(content === (await canvas()))
  await key('4')
  assert.equal(await read(() => flexDebug.menu.message.includes('距离太远')), true)
  close(delta(await pose(), atDistance), 0)
  await key('1')
  await screenTap(p, 120, 57)
  await idle()
  assert.ok(beforeTap === (await canvas()), 'Return to the home tab before testing a new approach')
  await key('1')
  console.log(
    'Fixed eye height and refusal of long-distance interactions, unbroken capture, tab, hand touch and spike suppression passed',
  )

  const screen = await canvas()
  const far = await screenPosition(p, 620, 57)
  assert.ok(far)
  await p.mouse.click(far.x, far.y)
  await idle()
  assert.ok(screen === (await canvas()), 'First tap only approaches')
  const reach = await read(() => flexDebug.guide.reach())
  assert.ok(reach.readable)
  const near = await screenPosition(p, 620, 57)
  const reading = await pose()
  await screenTap(p, 620, 57)
  await idle()
  assert.ok(screen !== (await canvas()), 'Second tap interacts')
  close(delta(await pose(), reading), 0)
  await shot('readable')
  await key('4')
  close(delta(await pose(), front), 0)
  console.log('Lab', { peak, far, near, width: reach.width, height: reach.height })
  await key('5')
  await click('查看三维台面')
  assert.equal(await read(() => flexDebug.view.index), 4)
  await key('4')
  assert.equal(await lens(), 0.64)
  assert.ok(await read(() => flexDebug.guide.reach().readable))
  await key('v')
  await lock(true)
  await p.mouse.down()
  await p.mouse.up()
  await lock(true)
  await idle()
  assert.equal(await lens(), 0.64)
  await key('v')
  await lock(false)
  await key('1')
  await click('进入沉浸')
  await lock(true)
  await p.waitForFunction(() => document.fullscreenElement === document.documentElement, null, {
    timeout: 4000,
  })
  await shot('fullscreen')
  await p.mouse.click(460, 362, { button: 'right' })
  await lock(true)
  await key('v')
  await lock(false)
  assert.ok(await read(() => !!document.fullscreenElement))
  await click('退出全屏')
  await p.waitForFunction(() => !document.fullscreenElement)
  await idle()
  assert.equal(await lens(), 0.64)
  await read(() => {
    document.documentElement.requestFullscreen = () =>
      Promise.reject(new Error('simulated fullscreen denial'))
    HTMLCanvasElement.prototype.requestPointerLock = () =>
      Promise.reject(new Error('simulated mouse denial'))
  })
  await click('进入沉浸')
  await idle()
  assert.equal(await read(() => !!document.fullscreenElement || flexDebug.menu.captured), false)
  assert.ok(await read(() => flexDebug.menu.message.includes('窗口')))
  const fallback = await pose()
  await drag()
  await idle()
  assert.ok(delta(await pose(), fallback) > 0.01)
  console.log('Desktop immersive mode, cursor release, window restoration, denied fallback and drag passed')
  assert.deepEqual(errors, [])
  console.log(
    'Orbit damping and idle, mode preferences, bob, pointer lock, fixed lens and adaptive touch passed',
  )
} finally {
  await browser?.close()
  await server.close()
}
