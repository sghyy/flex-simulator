import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out = process.env.FLEX_PRESENCE_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5519, strictPort: false, open: false, hmr: false, watch: null },
})
const options = [
  ['bodyVisible', '第一人称身体', 'First-person body'],
  ['armSwing', '行走摆臂', 'Arm swing'],
  ['operationHints', '操作提示', 'Action prompts'],
  ['directionHints', '方向辅助', 'Direction arrows'],
  ['cueSound', '提示音', 'Cue sound'],
]
const actions = [
  ['manualActions', '手动参与', 'Hands-on steps'],
  ['objectHighlights', '物件高亮', 'Object highlights'],
  ['bendAssist', '辅助俯身', 'Bend assist'],
  ['actionSounds', '动作音效', 'Action sounds'],
  ['ambientSounds', '环境音', 'Room tone'],
]
let browser
async function verify(touch) {
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: touch,
    isMobile: touch,
    deviceScaleFactor: touch ? 2 : 1,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 160))
  })
  // Capture canvas notices as they are painted. A language switch during
  // the lab welcome message must not turn that message into a setup error.
  await page.addInitScript(() => {
    const sourceStart = AudioBufferSourceNode.prototype.start
    window.contacts = 0
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (!this.loop) window.contacts++
      return sourceStart.apply(this, args)
    }
    // Take a parallel reading at the real output bus, without changing the
    // application signal or relying on the OS volume / browser mute state.
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (target, ...args) {
      if (target === this.context.destination) {
        const analyser = this.context.createAnalyser()
        connect.call(this, analyser)
        const samples = new Float32Array(analyser.fftSize)
        window.peak = () => {
          analyser.getFloatTimeDomainData(samples)
          return Math.max(...samples.map(Math.abs))
        }
      }
      return connect.call(this, target, ...args)
    }
    const original = CanvasRenderingContext2D.prototype.fillText
    window.setupError = false
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (args[0] === 'Could not update setup. Try again.') window.setupError = true
      return original.apply(this, args)
    }
  })
  const wait = async () => {
    await page.waitForFunction(() => !flexDebug.menu.switching && !flexDebug.view.transitioning)
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
  }
  const regions = () => page.evaluate(() => flexDebug.hud.regions())
  const general = () => page.evaluate(() => flexDebug.preferences.getSettings().general)
  const assembly = () => page.evaluate(() => ({ id: flexDebug.machine.root.uuid, state: flexDebug.state }))
  const use = async (title) => {
    const hits = (await regions()).filter((r) => r.title === title)
    assert.equal(hits.length, 1, 'Ambiguous or missing button ' + title)
    const { x, y } = hits[0]
    const { width, height } = page.viewportSize()
    assert.ok(x > 0 && x < width && y > 0 && y < height, title + ' outside viewport')
    if (touch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    await wait()
  }
  const capture = async (name) => {
    if (!out) return
    if (!touch) await page.mouse.move(4, 4)
    await wait()
    await page.screenshot({ path: resolve(out, 'pref-' + name + '.jpg'), quality: 95 })
  }
  const start = async () => {
    await page.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
    await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
    await wait()
  }
  async function checkBar(held) {
    const controls = await page.evaluate(() => {
      const { hud, padLayout } = flexDebug
      const pad = padLayout()
      return hud.regions().map(({ title, x, y }) => {
        const hit = hud.hit(x, y)
        const scale = x / (hit.x + hit.w / 2)
        return {
          title,
          hit: hit.title,
          x,
          y,
          w: hit.w * scale,
          h: hit.h * scale,
          aboveStick: !pad || y + (hit.h * scale) / 2 < pad.y - pad.radius,
        }
      })
    })
    const names = controls.map((c) => c.title)
    for (const title of ['Showroom', 'Lab', 'Settings', 'Tools', 'Immersive'])
      assert.ok(names.includes(title), 'Missing ' + title)
    assert.ok(names.some((s) => /^(Open|Close) window$/.test(s)))
    assert.equal(names.includes('Mouse look'), !touch)
    assert.equal(names.includes('Inspect'), held)
    const { width, height } = page.viewportSize()
    for (const b of controls) {
      assert.equal(b.hit, b.title)
      assert.ok(b.aboveStick)
      assert.ok(b.w / 2 <= b.x && b.x + b.w / 2 <= width)
      assert.ok(b.h / 2 <= b.y && b.y + b.h / 2 <= height)
      for (const a of controls)
        if (a !== b)
          assert.ok(
            Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2,
            a.title + ' overlaps ' + b.title,
          )
    }
    return controls.filter(({ title }) => title !== 'Inspect')
  }
  async function pickTarget(key) {
    const { x, y, hit } = await page.evaluate((key) => {
      const { hud, camera, work, studio } = flexDebug
      const point = studio.drawer[key]()
      if (key === 'tray') point.x -= 0.044
      const p = point.project(camera)
      const x = ((1 + p.x) * innerWidth) / 2,
        y = ((1 - p.y) * innerHeight) / 2
      return { x, y, hit: hud.hit(x, y)?.title ?? work.hit(p.x, p.y) }
    }, key)
    assert.equal(hit, key)
    if (touch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    await page.waitForFunction(
      (key) => flexDebug.hud.cues.current?.key === key,
      key === 'handle' ? 'tools:tray' : 'tools:pad',
    )
    await wait()
  }
  async function checkTools() {
    if (touch) await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => {
      const { view, camera, menu, studio } = flexDebug
      const eye = camera.position.clone().set(-0.82, view.eyeHeight, 0.87)
      view.standAt(eye, studio.drawer.handle(), true)
      menu.index = -1
    })
    await wait()
    const fixed = await checkBar(false)
    const chimes = () => page.evaluate(() => flexDebug.hud.cues.chimes)
    const count = await chimes()
    await use('Tools')
    await page.waitForFunction(() => flexDebug.hud.cues.current?.key === 'tools:handle')
    assert.equal(await chimes(), count + 1)
    await capture(touch ? 'tools-mobile' : 'tools-desktop')
    if (!touch) {
      const look = (away) =>
        page.evaluate((away) => {
          const { camera, view, studio } = flexDebug
          const eye = camera.position.clone()
          view.standAt(eye, away ? eye.clone().set(eye.x + 2, eye.y, eye.z) : studio.drawer.handle(), true)
        }, away)
      await look(true)
      await wait()
      assert.equal(await page.evaluate(() => flexDebug.hud.cues.arrow), undefined)
      await page.waitForFunction(() => !!flexDebug.hud.cues.arrow)
      await capture('tools-arrow')
      await look(false)
      await wait()
      assert.equal(await page.evaluate(() => flexDebug.hud.cues.arrow), undefined)
      assert.equal(await chimes(), count + 1)
    }
    await pickTarget('handle')
    await pickTarget('tray')
    assert.deepEqual(await checkBar(true), fixed, 'Picking up a tool must not move other buttons')
    const before = await chimes()
    const inspect = async (name) => {
      await use('Inspect')
      await page.waitForFunction(
        () => flexDebug.hud.cues.current?.key === 'inspect-tool' && flexDebug.work.state.lift === 1,
      )
      await capture(name)
      assert.equal(await chimes(), before)
      await use('Lower')
      await page.waitForFunction(() => !flexDebug.work.inspecting && !flexDebug.work.state.lift)
      assert.equal(await chimes(), before)
    }
    await inspect(touch ? 'inspect-mobile' : 'inspect-desktop')
    if (touch) {
      for (const viewport of [
        { width: 320, height: 568 },
        { width: 844, height: 390 },
      ]) {
        await page.setViewportSize(viewport)
        await wait()
        await checkBar(true)
        await capture(viewport.width === 320 ? 'tools-small' : 'tools-landscape')
      }
      await inspect('inspect-landscape')
    }
    console.log(
      'Toolbar and stick clear; drawer, pickup, inspection and lowering verified.',
      touch ? 'Three touch layouts.' : 'Delayed direction, clearing and cue suppression verified.',
    )
  }
  try {
    await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
    await start()
    const original = await assembly()
    const initial = await general()
    for (const [k] of [...options, ...actions]) assert.equal(initial[k], true)
    assert.equal(initial.soundVolume, 70)
    if (!touch) {
      await use('设置')
      await use('相机')
      assert.ok((await regions()).some((r) => r.title === '松手阻尼 标准'))
      await use('身体与提示')
      await capture('show')
      await use('操作与声音')
      await capture('show-sound')
      await use('关闭设置')
    }
    await use('实验室')
    await use('设置')
    await page.waitForFunction(() => window.peak?.() > 0.0001)
    assert.ok(!(await regions()).some((r) => r.title.startsWith('启动机位')))
    await capture(touch ? 'mobile-general' : 'general')
    await use('身体与提示')
    await capture(touch ? 'mobile' : 'lab')
    const wanted = { ...initial }
    for (const [k, name] of options) {
      await use(name + ' 关闭')
      wanted[k] = false
      assert.deepEqual(await general(), wanted)
    }
    await use('行走摆臂 开启')
    await use('方向辅助 开启')
    wanted.armSwing = wanted.directionHints = true
    await use('操作与声音')
    await capture(touch ? 'mobile-sound' : 'lab-sound')
    await use('总音量 静音')
    wanted.soundVolume = 0
    assert.deepEqual(await general(), wanted)
    await page.waitForFunction(() => window.peak() < 0.000001)
    const testEvents = () =>
      page.evaluate(() => {
        const player = flexDebug.hud.cues.sounds
        const before = window.contacts
        for (const name of [
          'drawerOpen',
          'drawerClose',
          'pick',
          'place',
          'tool',
          'connect',
          'disconnect',
          'windowOpen',
          'windowClose',
          'cloth',
          'tap',
        ])
          player.play(name, 0.04)
        player.walk(0.27)
        player.walk(0)
        return window.contacts - before
      })
    assert.equal(await testEvents(), 0)
    await use('总音量 70%')
    await page.waitForFunction(() => window.peak() > 0.0001)
    await use('总音量 −10')
    await use('总音量 +1')
    wanted.soundVolume = 61
    for (const [k, name] of actions) {
      await use(name + ' 关闭')
      wanted[k] = false
      assert.deepEqual(await general(), wanted)
    }
    await page.waitForFunction(() => window.peak() < 0.000001)
    assert.equal(await testEvents(), 0)
    await use('动作音效 开启')
    assert.ok((await testEvents()) >= 12)
    await page.waitForFunction(() => window.peak() > 0.0001)
    await use('动作音效 关闭')
    await page.waitForFunction(() => window.peak() < 0.000001)
    await use('保存设置')
    await use('还原默认')
    await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
    assert.deepEqual(await general(), initial)
    await use('读取设置')
    assert.deepEqual(await general(), wanted)
    if (!touch) {
      const downloaded = page.waitForEvent('download')
      await use('导出设置')
      const file = await downloaded
      assert.equal(file.suggestedFilename(), 'Flex-Settings.json')
      await use('还原默认')
      await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
      const picking = page.waitForEvent('filechooser')
      await use('导入设置')
      await (await picking).setFiles(await file.path())
      await page.waitForFunction(() => flexDebug.preferences.status === 'imported')
      assert.deepEqual(await general(), wanted)
    }
    await use('常规')
    await use('界面语言 English')
    await use('Camera')
    assert.ok((await regions()).some((r) => r.title === 'Head bob On'))
    await use('Body & cues')
    await capture(touch ? 'mobile-en' : 'lab-en')
    if (touch) {
      await page.setViewportSize({ width: 844, height: 390 })
      await wait()
      await capture('landscape')
    }
    for (const [k, , title] of options) {
      await use(title + ' On')
      assert.equal((await general())[k], true)
    }
    await use('Actions & sound')
    await capture(touch ? 'landscape-sound' : 'lab-sound-en')
    for (const [k, , title] of actions) {
      await use(title + ' On')
      assert.equal((await general())[k], true)
    }
    await use('Master volume +10')
    await use('Master volume −1')
    assert.equal((await general()).soundVolume, 70)
    await page.waitForFunction(() => window.peak() > 0.0001)
    await use('Close settings')
    await checkTools()
    assert.equal(await page.evaluate(() => window.setupError), false)
    assert.deepEqual(await assembly(), original)
    assert.equal(await page.evaluate(() => !!document.pointerLockElement), false)
    if (!touch) {
      await page.reload()
      await start()
      assert.deepEqual(await general(), wanted, 'Only explicit save persists on restart')
    }
    assert.deepEqual(errors, [])
    console.log(
      touch ? 'Touch · portrait and landscape' : 'Desktop · both themes and persistence',
      'passed. Ten options, volume and mute, room tone, save/load, bilingual labels, assembly unchanged.',
    )
  } finally {
    await page.close()
  }
}

try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  await verify(false)
  await verify(true)
} finally {
  await browser?.close()
  await server.close()
}
