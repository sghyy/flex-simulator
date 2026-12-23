import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
const server = await createServer({
  server: { host: '127.0.0.1', port: 5286, open: false, hmr: false, watch: null },
})
await server.listen()
const folder = process.env.GRAPHICS_CAPTURES
if (folder) mkdirSync(folder, { recursive: true })
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    hasTouch: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' || /GL_INVALID|INVALID_OPERATION|Program Info Log/.test(msg.text()))
      errors.push(msg.text().slice(0, 400))
  })
  const settle = async () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
          ),
        ),
    )
  const shot = async (name) => {
    await settle()
    if (folder) await page.screenshot({ path: join(folder, name + '.png'), timeout: 60000 })
  }
  const aim = async (title, touch = false) => {
    const r = await page.evaluate((t) => window.flexDebug.hud.regions().find((a) => a.title === t), title)
    assert.ok(r, 'Missing visible control ' + title)
    if (touch) await page.touchscreen.tap(r.x, r.y)
    else await page.mouse.click(r.x, r.y)
    await settle()
  }
  const read = () =>
    page.evaluate(() => {
      const d = window.flexDebug,
        g = d.graphics
      return {
        open: !!d.menu.settingsPage,
        active: d.studio.active,
        settings: g.getSettings(),
        actual: g.getEffectiveSettings(),
        caps: g.getCapabilities(),
        status: d.preferences.status,
        profile: g.platform.profile,
        root: d.machine.root.uuid,
        camera: d.camera.matrixWorld.toArray(),
        state: d.state,
        viewport: d.view.controls.target.toArray(),
        gl: d.renderer.getContext().getError(),
      }
    })
  const boot = async () => {
    await page.locator('#load').waitFor({ state: 'hidden', timeout: 90000 })
    await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
    await settle()
  }
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await boot()
  const initial = await read()
  assert.equal(initial.profile, 'developer')
  await shot('graphics-home')
  await aim('设置')
  await aim('界面语言 English')
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en-US')
  await aim('Device language 简体中文')
  assert.equal(await page.evaluate(() => flexDebug.machine.screen.language), 'zh-CN')
  await aim('Device language Follow interface')
  assert.equal(await page.evaluate(() => flexDebug.machine.screen.language), 'en-US')
  await aim('Interface language 简体中文')
  await aim('启动组合 甲板观察')
  await aim('启动机位 舱门')
  assert.equal((await read()).active, 'show')
  await aim('关于')
  await aim('还原默认')
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  await aim('图形')
  assert.ok((await read()).open)
  await shot('graphics-panel')
  if (initial.caps.hdr) {
    await page.evaluate(() => {
      for (let i = 0; i < 30; i++) flexDebug.graphics.sample(53)
    })
    const adapted = await read()
    assert.equal(adapted.settings.preset, 'auto')
    assert.equal(adapted.actual.reflection, false)
    await aim('图形 · 光影')
    await aim('台面反射')
    assert.equal((await read()).actual.reflection, true)
    await aim('图形 · 画面')
    await aim('还原默认')
    await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  }
  await aim('画质预设 流畅')
  const low = await read()
  assert.equal(low.actual.msaa, 0)
  if (low.caps.hdr) assert.equal(low.actual.renderScale, 0.75)
  await aim('画质预设 高')
  await aim('渲染比例 125%')
  await aim('帧率上限 30')
  if (initial.caps.hdr) await aim('FXAA')
  await aim('图形 · 光影')
  await aim('主灯阴影 1024')
  await aim('场景曝光 90%')
  if (initial.caps.hdr) await aim('台面反射')
  await aim('保存设置')
  const edited = await read()
  assert.equal(edited.settings.preset, 'custom')
  assert.equal(edited.actual.fps, 30)
  assert.equal(edited.actual.exposure, 90)
  assert.equal(edited.actual.shadow, 1024)
  assert.equal(edited.gl, 0)
  assert.deepEqual(edited.state, initial.state)
  assert.equal(edited.root, initial.root)
  assert.deepEqual(edited.camera, initial.camera)
  assert.deepEqual(edited.viewport, initial.viewport)
  await shot('graphics-light')
  await aim('实验室')
  await page.waitForFunction(() => window.flexDebug.studio.active === 'lab')
  await page.waitForTimeout(250)
  assert.deepEqual((await read()).actual, {...edited.actual,dof:false})
  await shot('graphics-lab')
  const download = page.waitForEvent('download')
  await aim('导出设置')
  const data = await download
  assert.equal(data.suggestedFilename(), 'Flex-Settings.json')
  await aim('还原默认')
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  assert.equal((await read()).settings.preset, 'auto')
  await aim('读取设置')
  assert.deepEqual((await read()).settings, edited.settings)
  const importFile = async (input) => {
    const chooser = page.waitForEvent('filechooser')
    await aim('导入设置')
    await (await chooser).setFiles(input)
    await page.waitForTimeout(250)
  }
  await importFile({
    name: 'layout.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"format":"flex-static/1"}'),
  })
  assert.deepEqual((await read()).settings, edited.settings)
  assert.equal((await read()).status, 'badFile')
  await aim('还原默认')
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  await importFile(await data.path())
  assert.deepEqual((await read()).settings, edited.settings)
  await aim('关闭设置')
  assert.ok(!(await read()).open)
  await page.reload()
  await boot()
  assert.deepEqual((await read()).settings, edited.settings)
  await page.keyboard.press('g')
  await settle()
  await aim('图形 · 材质')
  await aim('表面微纹 50%')
  await shot('graphics-material')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(350)
  await aim('图形 · 画面', true)
  await aim('画质预设 均衡', true)
  await shot('graphics-touch')
  assert.equal((await read()).settings.preset, 'balanced')
  await aim('还原默认', true)
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  await aim('保存设置', true)
  await page.keyboard.press('Escape')
  await settle()
  assert.ok(!(await read()).open)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.keyboard.press('c')
  await page.keyboard.press('g')
  await settle()
  assert.ok((await read()).open)
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => flexDebug.menu.selected), 'left')
  await page.keyboard.press('Escape')
  await settle()
  await page.waitForTimeout(700)
  const frames = await page.evaluate(() => flexDebug.frames)
  await page.waitForTimeout(400)
  assert.equal(await page.evaluate(() => flexDebug.frames), frames)
  assert.equal((await read()).gl, 0)
  assert.deepEqual(errors, [])
  console.log(
    'Graphics controls, camera, assembly, environment, persistence, JSON, touch, idle and WebGL passed',
  )
} finally {
  await browser?.close()
  await server.close()
}
