import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out = process.env.FLEX_FIRST_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5387, watch: null, hmr: false, open: false },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1024, height: 600 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (!request.url().startsWith(server.resolvedUrls.local[0])) errors.push(request.url())
  })
  await page.route('**/first-test', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><body style="margin:0"></body></html>',
  }))
  await page.goto(server.resolvedUrls.local[0] + 'first-test')
  for (const zh of [false, true]) {
    const { shots, pages } = await page.evaluate(async ({ zh, capture }) => {
      const { createFirstSetup } = await import('/src/flex/display/firstSetup.ts')
      const { painter } = await import('/src/flex/display/protocolPaint.ts')
      const { loadDisplayFonts } = await import('/src/flex/display/displayFonts.ts')
      await loadDisplayFonts()
      const canvas = document.createElement('canvas')
      canvas.width = 1024
      canvas.height = 600
      document.body.replaceChildren(canvas)
      const ctx = canvas.getContext('2d')
      const store = JSON.stringify(localStorage)
      const session = JSON.stringify(sessionStorage)
      const ui = createFirstSetup()
      let host, texts
      let exits = 0
      const shots = {}
      const visited = new Set()
      function check(ok, expected) {
        if (!ok) throw Error(JSON.stringify({ page: ui.page, expected, texts }))
      }
      const draw = ctx.fillText.bind(ctx)
      ctx.fillText = (s, x, y, ...args) => {
        const w = ctx.measureText(s).width
        const left = x - (ctx.textAlign === 'center' ? w / 2 : ctx.textAlign === 'right' ? w : 0)
        check(left >= 0 && left + w <= 1024 && y > 0 && y < 600, s)
        texts.push(s)
        draw(s, x, y, ...args)
      }
      const lang = (en, cn) => zh ? cn : en
      function show(id) {
        check(id === ui.page, id)
        texts = []
        host = painter(ctx, !zh, 0)
        ui.paint(host, () => { exits++ })
        check(host.t('en', 'zh') === lang('zh', 'en'), 'unchanged host language')
        check(host.hits.length > 0, 'no dead end')
        check(!texts.some(s => s.endsWith('…') && !/Searching|搜索/.test(s)), 'untruncated copy')
        check(!texts.some(s => /successfully connected|成功连接|ready to go|已准备就绪|updated successfully|更新成功/i.test(s)), 'no false success')
        check(store === JSON.stringify(localStorage) && session === JSON.stringify(sessionStorage), 'no persisted changes')
        visited.add(ui.page)
        if (capture && !shots[id]) shots[id] = canvas.toDataURL()
      }
      function tap(x, y, id) {
        const hits = host.hits.filter(h => x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h)
        check(hits.length === 1, { x, y, count: hits.length })
        const before = exits
        hits[0].run()
        if (id === 'exit') check(exits === before + 1, 'exit')
        else {
          check(exits === before, 'unexpected exit')
          show(id)
        }
      }
      function back(id) { tap(64, 60, id) }
      function start() {
        ui.open(zh)
        show('ChooseLanguage')
        check(texts.includes(lang('Choose your language', '选择语言')), 'initial language')
      }
      start()
      back('exit')
      start()
      tap(212, zh ? 221 : 313, 'ChooseLanguage')
      check(texts.includes(lang('选择语言', 'Choose your language')), 'temporary language')
      back('exit')
      start()
      tap(512, 524, 'Welcome')
      tap(512, 499, 'NetworkSetupMenu')
      tap(235, 351, 'ConnectViaWifi')
      tap(211, 164, 'RobotSettingsJoinOtherNetwork')
      tap(56, 330, 'RobotSettingsJoinOtherNetwork')
      tap(166, 330, 'RobotSettingsJoinOtherNetwork')
      tap(870, 62, 'RobotSettingsSelectAuthenticationType')
      tap(870, 62, 'RobotSettingsSetWifiCred')
      tap(870, 62, 'RobotSettingsWifiConnect')
      check(texts.includes(lang('Network connections are unavailable in this simulator.', '模拟器不建立网络连接。')), 'offline feedback')
      tap(766, 520, 'RobotSettingsSetWifiCred')
      back('RobotSettingsSelectAuthenticationType')
      tap(512, 509, 'AlternativeSecurityTypeModal')
      tap(512, 412, 'ConnectViaUSB')
      back('NetworkSetupMenu')
      tap(200, 309, 'ConnectViaWifi')
      tap(512, 520, 'CheckUpdates')
      back('NetworkSetupMenu')
      tap(512, 330, 'ConnectViaEthernet')
      tap(263, 525, 'NetworkDetailsModal')
      check(texts.filter(t => t === lang('No data', '无数据')).length === 3, 'no mock addresses')
      tap(827, 163, 'ConnectViaEthernet')
      tap(761, 506, 'CheckUpdates')
      tap(512, 477, 'ErrorUpdateSoftware')
      tap(741, 501, 'CheckUpdates')
      tap(512, 477, 'ErrorUpdateSoftware')
      tap(274, 501, 'EmergencyStop')
      back('NetworkSetupMenu')
      tap(876, 335, 'ConnectViaUSB')
      tap(802, 65, 'EmergencyStop')
      tap(512, 504, 'RobotNameEditor')
      tap(868, 62, 'RobotNameEditor')
      check(texts.some(s => /Oops!|哎呀/.test(s)), 'name validation')
      for (const x of [56, 160, 260]) tap(x, 358, 'RobotNameEditor')
      tap(852, 62, 'ConfirmRobotName')
      check(texts.some(s => s.includes('qwe')), 'preview name')
      tap(532, 524, 'WelcomeModal')
      tap(512, 455, 'exit')
      start()
      tap(512, 524, 'Welcome')
      tap(512, 499, 'NetworkSetupMenu')
      tap(876, 335, 'ConnectViaUSB')
      tap(802, 65, 'EmergencyStop')
      tap(512, 504, 'RobotNameEditor')
      check(!texts.includes('qwe'), 'name discarded')
      for (let i = 0; i < 17; i++) tap(160, 358, 'RobotNameEditor')
      tap(852, 62, 'ConfirmRobotName')
      check(texts.some(s => s.includes('w'.repeat(17))), 'full name')
      back('RobotNameEditor')
      back('EmergencyStop')
      back('NetworkSetupMenu')
      back('Welcome')
      back('ChooseLanguage')
      back('exit')
      return { shots, pages: [...visited] }
    }, { zh, capture: Boolean(out) })
    for (const [key, uri] of Object.entries(shots))
      writeFileSync(resolve(out, (zh ? 'zh-' : 'en-') + key + '.png'), Buffer.from(uri.split(',')[1], 'base64'))
    console.log(zh ? 'zh-CN' : 'en-US', pages.length, 'views', pages.join(', '))
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
