import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out = process.env.FLEX_PROTOCOL_NAV_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5299, watch: null, hmr: false, open: false },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const p = await browser.newPage({ viewport: { width: 1024, height: 600 } })
  const errors = []
  p.on('pageerror', e => errors.push(e.message))
  await p.route('**/test-nav', r => r.fulfill({
    contentType: 'text/html', body: '<!doctype html><body style="margin:0"></body>',
  }))
  for (const language of ['en-US', 'zh-CN']) {
    await p.goto(server.resolvedUrls.local[0] + 'test-nav')
    await p.evaluate(async lang => {
      const { createScreen } = await import('/src/flex/display/screen.ts')
      const { loadDisplayFonts } = await import('/src/flex/display/displayFonts.ts')
      await loadDisplayFonts()
      const screen = createScreen(() => {})
      document.body.appendChild(screen.canvas)
      const ctx = screen.canvas.getContext('2d')
      const labels = []
      const draw = ctx.fillText.bind(ctx)
      ctx.fillText = (text, ...args) => { labels.push(text); draw(text, ...args) }
      const row = (slot, part, label, kind = 'labware') => ({ slot, part, label, actual: label, kind, match: true })
      const view = {
        id: 'preview',
        title: 'Universal demonstration with a long title for checking the instrument panel',
        author: 'Studio', description: 'Preview', api: '2.21',
        params: [{ key: 'label', name: 'Title', default: 'A', value: 'A' }],
        rows: [
          row('A1', 'temperature', 'Module', 'module'),
          row('C1', 'sample-a', 'Adapter'),
          row('C1+', 'corning_96_wellplate_360ul_flat', 'Example plate'),
        ],
        liquids: ['Blue'], pinned: false, phase: 'idle',
        busy: false, ready: true, canUndo: false, doorOpen: false, message: '',
        strategy: 'verify', supported: true, runId: '', steps: [], index: 0, elapsedMs: 0, hasTips: false,
        history: [{ runId: 'record', startedAt: 1000, endedAt: 2000, result: 'completed' }],
      }
      const actions = []
      screen.setLanguage(lang)
      screen.bindProtocol({
        read: () => view,
        act(action) {
          actions.push(action.type)
          if (action.type === 'pin') view.pinned = !view.pinned
        },
      })
      window.nav = { screen, view, labels, actions }
    }, language)
    const en = language === 'en-US'
    const shot = async name => {
      if (out) await p.screenshot({ path: resolve(out, language + '-' + name + '.png') })
    }
    const tap = (...pos) => p.evaluate(coords => {
      nav.labels.length = 0
      nav.screen.tap(...coords)
    }, pos)
    const scroll = dy => p.evaluate(y => nav.screen.scroll(y), dy)
    const key = () => p.evaluate(() => nav.screen.pressKey)
    const has = async (english, chinese) => {
      const match = en ? english : chinese
      const list = await p.evaluate(() => nav.labels)
      assert.ok(list.some(l => l.includes(match)), match + ' missing in ' + JSON.stringify(list))
    }
    await tap(345, 55)
    await tap(828, 533)
    await has('Attach a pipette', '安装移液器')
    await shot('attach')
    await tap(686, 402)
    assert.equal(await p.evaluate(() => nav.screen.protocolActive), false)
    await p.evaluate(() => nav.screen.setInstruments('Demo', null))
    await tap(345, 55)
    await tap(828, 533)
    await has('Create new transfer', '新建快速转移')
    await tap(733, 68)
    await has('Exit quick transfer?', '退出快速转移？')
    await tap(340, 391)
    await has('Create new transfer', '新建快速转移')
    for (let i=1; i<=12; i++) {
      const before=await key()
      await tap(895,65)
      assert.notEqual(await key(),before)
      if (i===1 || i===12) await shot('preview-'+i)
    }
    await has('Summary and settings','摘要和设置')
    await tap(834,62)
    await tap(304,444)
    await has('Name quick transfer','命名快速转移')
    await tap(842,135)
    await tap(842,135)
    await tap(733, 68)
    await tap(689, 402)
    await tap(300, 248, true)
    await tap(490, 396)
    await has('protected', '受保护')
    const keyBefore = await key()
    await tap(680, 432)
    assert.equal(await key(), keyBefore)
    await shot('delete')
    await tap(320, 433)
    await tap(300, 248, true)
    await tap(490, 302)
    assert.ok(await p.evaluate(() => nav.view.pinned))
    const pinned = await key()
    await tap(304, 445)
    assert.equal(await key(), pinned)
    await tap(163, 241)
    await has('Start setup', '开始准备')
    await tap(316, 113)
    await shot('title')
    await tap(273, 193)
    await tap(490, 316)
    await has('customize', '修改')
    await tap(496, 472)
    await tap(728, 192)
    await scroll(999)
    await tap(708, 515)
    await has('protected', '受保护')
    await tap(343, 434)
    await p.evaluate(() => {
      nav.view.phase = 'setup'
      nav.screen.refreshProtocol()
    })
    await tap(411, 408)
    await tap(636, 62)
    await has('docs.opentrons.com', 'docs.opentrons.com')
    await tap(511, 469)
    await tap(519, 533)
    await has('List view', '列表视图')
    await shot('hardware')
    await tap(53, 61)
    await tap(411, 502)
    await tap(793, 66)
    await has('measured', '实测')
    await tap(680, 485)
    await scroll(999)
    await tap(441, 423)
    await has('List view', '列表视图')
    await shot('map')
    await tap(328, 324)
    await has('Total stacked', '堆叠数量')
    await shot('stack')
    await tap(712, 333)
    await has('No per-well', '逐孔')
    await tap(505, 488)
    await tap(58, 64)
    await tap(518, 540)
    await has('Map view', '地图视图')
    await tap(361, 220)
    await has('Total stacked', '堆叠数量')
    await tap(58, 64)
    await tap(58, 64)
    await tap(461, 512)
    await has('Confirm preferences', '确认偏好设置')
    await tap(897, 258)
    await scroll(999)
    await tap(895, 551)
    await has('Preview image', '预览图像')
    await tap(51, 64)
    await shot('camera')
    await tap(770, 63)
    await has('Enabled', '已启用')
    await tap(457, 515)
    await tap(886, 255)
    await has('Camera enabled', '摄像头已启用')
    await tap(51, 64)
    // Switching sessions consumes the previous view, it must not carry over
    // the previous run's preferences, confirmation or scroll position.
    await p.evaluate(() => {
      nav.view.runId = 'new'
      nav.screen.refreshProtocol()
    })
    await scroll(999)
    await tap(457, 515)
    await has('Confirm preferences', '确认偏好设置')
    await has('Disabled', '已停用')
    assert.equal(await p.evaluate(() => localStorage.getItem('flex-simulator.odd.v1')), null)
    assert.deepEqual(await p.evaluate(() => nav.actions), ['pin'])
  }
  assert.deepEqual(errors, [])
  console.log('ODD protocol navigation passed in both languages, including read-only dialogs and per-run preferences')
} finally {
  await browser?.close()
  await server.close()
}
