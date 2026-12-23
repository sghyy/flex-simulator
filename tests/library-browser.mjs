import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { uiOnly } from './support/ui-only.mjs'

const out = process.env.FLEX_LIBRARY_CAPTURE
if (out) await mkdir(out, { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 0, watch: null, hmr: false, open: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, locale: 'zh-CN' })
  if(process.env.FLEX_UI_ONLY) await uiOnly(page)
  const errors = []
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
  const regions = () => page.evaluate(() => flexDebug.hud.regions())
  const wait = async () => {
    await page.locator('#load').waitFor({ state: 'hidden', timeout: 150000 })
    await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
    await page.evaluate(() => flexDebug.playback.library.ready)
  }
  const settle = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  const capture = async name => {
    await settle()
    for (const { title, x, y } of await regions()) {
      const { width, height } = page.viewportSize()
      assert.ok(x > 0 && x < width && y > 0 && y < height, 'Out of bounds: ' + title)
    }
    if (out) await page.screenshot({ path: join(out, name + '.png') })
  }
  const click = async title => {
    const all = await regions()
    const hit = all.find(r => r.title === title)
    assert.ok(hit, 'Missing ' + title + ' in ' + all.map(r => r.title).join(' / '))
    await page.mouse.click(hit.x, hit.y)
    await settle()
  }
  const ready = () => page.waitForFunction(() => !flexDebug.playback.catalog?.busy && !flexDebug.playback.loading,undefined,{timeout:120000})
  const state = () => page.evaluate(() => {
    const p = flexDebug.playback
    return {
      persistent: p.library.persistent,
      imported: p.library.entries.filter(e => !e.builtin).map(e => [e.id, e.title]),
      recent: p.library.entries.filter(e => e.lastUsed).map(e => e.id),
      selected: p.catalog?.id, error: p.catalog?.message,
    }
  })
  const add = async source => {
    const pending = page.waitForEvent('filechooser')
    await click('导入分析 JSON')
    await (await pending).setFiles({ name: 'test-display.json', mimeType: 'application/json', buffer: Buffer.from(source) })
    await ready()
  }
  const url = server.resolvedUrls.local[0] + '?direct-scene'
  await page.goto(url)
  await wait()
  await click('协议库')
  assert.equal((await state()).persistent, true)
  await click('我的导入')
  assert.deepEqual((await state()).imported, [])
  await capture('empty')
  await click('内置')
  await click('Flex · Universal Lab Demo')
  await capture('universal')
  await click('临时预览')
  await ready()
  assert.equal(await page.evaluate(() => flexDebug.playback.current?.id), 'universal',
    await page.evaluate(()=>flexDebug.playback.catalog?.message || flexDebug.menu.message))
  await page.evaluate(() => flexDebug.playback.close())
  await click('协议库')
  await click('最近使用')
  assert.deepEqual((await state()).recent, ['universal'])
  await add('{')
  assert.ok((await state()).error)
  assert.deepEqual((await state()).imported, [])
  const source = JSON.stringify({
    metadata: { protocolName: 'Fixture · 灯光', author: 'Local' },
    runTimeParameters: [{ displayName: 'Hidden parameter' }],
    commands: [{ commandType: 'setRailLights', params: { on: false }, result: {} }],
  })
  await add(source)
  const after = await state()
  assert.equal(after.imported.length, 1)
  assert.equal(after.imported[0][0], after.selected)
  await page.setViewportSize({ width: 390, height: 844 })
  await capture('imported-portrait')
  await click('返回列表')
  await click('我的导入')
  await capture('mine')
  await click('Fixture · 灯光')
  await click('移除')
  await click('取消移除')
  await page.setViewportSize({ width: 844, height: 390 })
  await capture('detail-landscape')
  await click('临时预览')
  await ready()
  assert.equal(await page.evaluate(() => flexDebug.playback.current?.id), after.selected)
  await page.evaluate(() => flexDebug.playback.close())
  await page.reload()
  await wait()
  assert.deepEqual((await state()).imported, after.imported)
  assert.deepEqual((await state()).recent, [after.selected, 'universal'])
  assert.equal(await page.evaluate(async id => (await flexDebug.playback.library.recording(id)).title, after.selected),
    'Fixture · 灯光')
  await click('协议库')
  await click('我的导入')
  await click('Fixture · 灯光')
  await click('移除')
  await click('确认移除')
  await ready()
  assert.deepEqual((await state()).imported, [])
  await page.reload()
  await wait()
  assert.deepEqual((await state()).imported, [])
  assert.deepEqual((await state()).recent, ['universal'])
  assert.deepEqual(errors, [])
  console.log('Library verified: empty, built-in, bad file, import, portrait/landscape, preview, recent, reload and removal.')
} finally {
  await browser?.close()
  await server.close()
}
