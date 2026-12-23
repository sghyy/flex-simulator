import assert from 'node:assert/strict'
import { screenTap } from './screen-touch.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({
  server: { host: '127.0.0.1', port: 5329, open: false, hmr: false, watch: null },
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
    await p.mouse.move(4, 4)
    await p.waitForTimeout(260)
    await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 95 })
  }
  const device = () =>
    read(() => {
      const { menu, machine, state } = flexDebug
      return {
        root: machine.root.uuid,
        state,
        door: menu.open,
        stock: menu.stock,
        installed: [...machine.installed].map(([id, m]) => [id, m.uuid]).sort(),
      }
    })
  const pose = () => read(() => flexDebug.camera.matrixWorld.toArray())
  const same = (a, b) =>
    assert.ok(
      a.every((v, i) => Math.abs(v - b[i]) < 1e-7),
      JSON.stringify({ a, b }),
    )
  const mode = () => read(() => flexDebug.menu.environment)
  const step = () => read(() => flexDebug.machine.screen.instrumentStep)
  assert.deepEqual(await read(() => Object.keys(flexDebug.state)), ['A3'])
  assert.equal(await read(() => flexDebug.state.A3.part), 'trash')
  assert.equal(await mode(), 'show')
  await shot('showroom')
  await click('配置')
  if (out) await p.waitForTimeout(2600)
  await shot('catalog')
  await click('恢复空载')
  await click('选择左安装位')
  await click('八通道 1000 µL')
  await click('确认变更')
  await click('选择B1')
  await click('分类 模块')
  if (out) await p.waitForTimeout(2750)
  await shot('catalog-modules')
  await click('热循环模块 Gen 2')
  await click('确认变更')
  await click('打开舱门')
  await click('选择右安装位')
  await click('单通道 50 µL')
  const saved = await device()
  assert.ok(saved.state.B1 && saved.state.left && !saved.state.right)
  const orbit = await pose()
  await click('实验室')
  assert.equal(await mode(), 'lab')
  assert.deepEqual(await device(), saved)
  assert.deepEqual(
    await read(() => [
      flexDebug.menu.selected,
      flexDebug.menu.pending ?? null,
      !!flexDebug.menu.installation,
    ]),
    [null, null, false],
  )
  assert.ok(!(await titles()).includes('配置'))
  await key('c')
  await key('m')
  assert.equal(await read(() => flexDebug.menu.selected), null)
  assert.deepEqual(await device(), saved)
  await shot('laboratory')
  const first = await pose()
  await p.mouse.move(320, 370)
  await p.mouse.down()
  await p.mouse.move(356, 356, { steps: 4 })
  await p.mouse.up()
  const turned = await pose()
  assert.notDeepEqual(turned, first)
  same(turned.slice(12), first.slice(12))
  await p.keyboard.down('d')
  await p.waitForTimeout(230)
  await p.keyboard.up('d')
  await idle()
  const moved = await pose()
  assert.ok(Math.abs(moved[12] - first[12]) > 0.02)
  await key('4')
  assert.equal(await read(() => flexDebug.guide.reach().readable), true)
  for (const name of ['触摸屏', '机前', '舱门', '甲板', '返回', '整机'])
    assert.ok(!(await titles()).includes(name))
  await screenTap(p, 620, 57)
  await idle()
  await shot('operator-screen')
  await screenTap(p, 500, 276)
  assert.equal(await step(), 'choose')
  await key('e')
  assert.equal(await mode(), 'lab')
  assert.equal(await step(), 'choose')
  await key('Escape')
  if ((await step()) === 'exit') await screenTap(p, 740, 522)
  await idle()
  assert.equal(await step(), null)
  await key('4')
  same(await pose(), moved)
  const hardwarePage = await read(() => flexDebug.machine.screen.canvas.toDataURL())
  await click('展厅')
  same(await pose(), orbit)
  assert.deepEqual(await device(), saved)
  await click('触摸屏')
  await shot('shared-hardware')
  const samePage = () => read(() => flexDebug.machine.screen.canvas.toDataURL())
  assert.ok((await samePage()) === hardwarePage, 'hardware page survives changing rooms')
  await screenTap(p, 500, 276)
  await idle()
  assert.equal(await step(), null)
  assert.ok((await samePage()) !== hardwarePage, 'showroom explains the installation restriction')
  await click('进入实验室操作')
  assert.equal(await mode(), 'lab')
  await key('Escape')
  same(await pose(), moved)
  await key('1')
  await key('e')
  await key('1')
  await key('e')
  same(await pose(), first)
  await p.waitForTimeout(2400)
  await shot('lab-front')
  assert.deepEqual(await device(), saved)
  await p.setViewportSize({ width: 390, height: 844 })
  await idle()
  await shot('lab-phone')
  await key('4')
  await shot('display-phone')
  await key('e')
  await click('配置')
  await shot('catalog-phone')
  await key('Escape')
  await p.waitForTimeout(2600)
  const frames = await read(() => flexDebug.frames)
  await p.waitForTimeout(450)
  assert.equal(await read(() => flexDebug.frames), frames)
  assert.equal(await read(() => flexDebug.renderer.getContext().getError()), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Modes · shared machine and part identity, discarded draft, walking, wizard lock, bookmarks, shared display with lab-only installation, narrow layout and idle passed',
  )
} finally {
  await browser?.close()
  await server.close()
}
