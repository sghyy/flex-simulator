import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out = process.env.FLEX_CONNECTED_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5385, watch: null, hmr: false, open: false },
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
  await page.route('**/connected-test', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><body style="margin:0"></body></html>',
  }))
  await page.goto(server.resolvedUrls.local[0] + 'connected-test')
  for (const zh of [false, true]) {
    const { shots, pages } = await page.evaluate(async ({ zh, capture }) => {
      const { painter } = await import('/src/flex/display/protocolPaint.ts')
      const { createConnectedPages } = await import('/src/flex/display/connectedPages.ts')
      const { loadDisplayFonts } = await import('/src/flex/display/displayFonts.ts')
      await loadDisplayFonts()
      const canvas = document.createElement('canvas')
      canvas.width = 1024
      canvas.height = 600
      document.body.replaceChildren(canvas)
      const ctx = canvas.getContext('2d')
      const shots = {}
      let active, texts, offset, current
      let name = 'Opentrons Flex'
      let history = []
      let state = {}
      const painted = new Set()
      const ui = createConnectedPages({ history: () => history, assembly: () => state })
      function check(ok, expected) {
        if (!ok) throw Error(JSON.stringify({ current, expected, texts }))
      }
      const draw = ctx.fillText.bind(ctx)
      ctx.fillText = (s, x, y, ...rest) => {
        const width = ctx.measureText(s).width
        const left = x - (ctx.textAlign === 'center' ? width / 2 : ctx.textAlign === 'right' ? width : 0)
        check(left >= 0 && left + width <= 1024, s)
        texts.push(s)
        draw(s, x, y, ...rest)
      }
      function show(id) {
        if (ui.page !== current) offset = 0
        current = ui.page
        check(!id || id === current, id)
        texts = []
        active = painter(ctx, zh, offset)
        ui.paint(active, () => { current = 'Settings' }, name, value => { name = value })
        check(!texts.some(s => s.endsWith('…') && !s.includes('Searching') && !s.includes('搜索')), 'uncut labels')
        check(active.hits.some(h => h.run), 'interactive regions')
        painted.add(current)
        if (capture && !shots[current]) shots[current] = canvas.toDataURL()
      }
      function open(key) {
        ui.open(key)
        show(key)
      }
      function tap(x, y, id) {
        const hits = active.hits.filter(h => x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h)
        check(hits.length === 1, { x, y, count: hits.length })
        hits[0].run()
        if (current === 'Settings') check(id === current, id)
        else show(id)
      }
      function includes(en, cn = en) {
        check(texts.includes(zh ? cn : en), zh ? cn : en)
      }
      function back(id = 'Settings') { tap(55, 60, id) }
      function submit(id) { tap(870, 62, id) }
      open('RobotName')
      submit('RobotName')
      for (let i = 0; i < 18; i++) tap(60, 365)
      submit('RobotName')
      check(name === 'Opentrons Flex', name)
      tap(955, 540)
      submit('Settings')
      check(name === 'q'.repeat(17), name)
      open('RobotName')
      tap(69, 540)
      tap(60, 365)
      tap(65, 455)
      tap(305, 368)
      includes('Q1')
      back()
      check(name === 'q'.repeat(17), name)
      open('NetworkSettings')
      tap(190, 254, 'EthernetConnectionDetails')
      includes('No data', '无数据')
      back('NetworkSettings')
      tap(190, 151, 'RobotSettingsWifi')
      includes('Offline preview · Network scanning is off', '离线预览 · 不会扫描网络')
      tap(195, 151, 'RobotSettingsJoinOtherNetwork')
      tap(56, 330)
      submit('RobotSettingsJoinOtherNetwork')
      includes('Must be 2–32 characters long', '长度必须为 2–32 个字符')
      tap(160, 330)
      submit('RobotSettingsSelectAuthenticationType')
      tap(512, 508, 'AlternativeSecurityTypeModal')
      tap(67, 213, 'RobotSettingsSelectAuthenticationType')
      submit('RobotSettingsSetWifiCred')
      includes('••••••••')
      check(!active.hits.some(h => h.x < 60 && h.y >= 300 && h.y < 350), 'password disabled')
      submit('RobotSettingsWifiConnect')
      includes('Network connections are unavailable in this simulator.', '模拟器不建立网络连接。')
      tap(766, 520, 'RobotSettingsSetWifiCred')
      back('RobotSettingsWifi')
      tap(195, 151, 'RobotSettingsJoinOtherNetwork')
      for (let i = 0; i < 2; i++) tap(56, 330)
      submit('RobotSettingsSelectAuthenticationType')
      tap(512, 308)
      submit('RobotSettingsWifiConnect')
      tap(766, 520, 'RobotSettingsSelectAuthenticationType')
      tap(512, 508, 'AlternativeSecurityTypeModal')
      tap(512, 427, 'ConnectViaUSB')
      back('NetworkSettings')
      back()

      open('Devices')
      includes('No devices connected', '未连接任何设备')
      state = {
        C3: { part: 'stackerMagnetic', usbPort: 7 }, A3: { part: 'stacker', usbPort: 7 },
        C1: { part: 'temperature', usbPort: 2 }, A2: { part: 'magnetic' },
      }
      show()
      includes('USB-7 / S-1')
      includes('USB-7 / S-3')
      check(texts.indexOf('USB-2') >= 0 && texts.indexOf('USB-2') < texts.indexOf('USB-7 / S-1'), 'USB order')
      if (capture) shots.DeviceList = canvas.toDataURL()
      state = {}
      show('Devices')
      includes('No devices connected', '未连接任何设备')
      back()
      open('FileManager')
      tap(855, 70, 'DownloadDiagnosticFiles')
      includes('No external memory drives detected', '未检测到外部存储设备')
      tap(932, 100, 'FileManager')
      tap(705, 161, 'ProtocolRunRecords')
      includes('No run records found', '未找到运行记录')
      history = Array.from({ length: 6 }, (_, i) => ({
        runId: String(i), title: 'Demo ' + i, startedAt: 1700000000000 - i * 1000, result: ['stopped', 'failed', 'completed'][i % 3],
      }))
      show()
      check(active.limit > 0, 'Scrollable history')
      if (capture) shots.RunList = canvas.toDataURL()
      const historyBefore = JSON.stringify(history)
      offset = active.limit
      show()
      tap(930, 529, 'ConfirmRunRecord')
      tap(719, 92, 'DownloadRunRecord')
      tap(932, 100, 'ProtocolRunRecords')
      tap(926, 303, 'ConfirmRunRecord')
      tap(702, 177, 'DeleteRunRecord')
      tap(932, 100, 'ProtocolRunRecords')
      tap(616, 65, 'DownloadProtocolRunRecords')
      tap(932, 100, 'ProtocolRunRecords')
      tap(887, 65, 'ConfirmDeleteAllRunRecords')
      tap(448, 416, 'DownloadProtocolRunRecords')
      tap(932, 100, 'ProtocolRunRecords')
      tap(887, 65, 'ConfirmDeleteAllRunRecords')
      tap(432, 476, 'DeleteProtocolRunRecords')
      tap(932, 100, 'ProtocolRunRecords')
      check(JSON.stringify(history) === historyBefore, 'read-only history')
      tap(926, 303, 'ConfirmRunRecord')
      history = history.slice(1)
      show()
      check(ui.page === 'ProtocolRunRecords', 'Dismiss a stale single-record action')
      show()
      tap(887, 65, 'ConfirmDeleteAllRunRecords')
      history = []
      show()
      check(ui.page === 'ProtocolRunRecords', 'Dismiss a stale delete-all confirmation')
      includes('No run records found', '未找到运行记录')
      tap(282, 150, 'FileManager')
      back()
      return { shots, pages: [...painted] }
    }, { zh, capture: Boolean(out) })
    for (const [name, uri] of Object.entries(shots))
      writeFileSync(resolve(out, (zh ? 'zh-' : 'en-') + name + '.png'), Buffer.from(uri.split(',')[1], 'base64'))
    console.log(zh ? 'zh-CN' : 'en-US', pages.length, 'views', pages.join(', '))
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
