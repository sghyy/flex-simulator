import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
const file = pathToFileURL(resolve(process.argv[2] ?? 'dist/docs/index.html')).href
const out = process.env.FLEX_DOCS_CAPTURE
if (out) await mkdir(out, { recursive: true })
try {
  const errors = []
  for (const [width, height] of [[1366, 840], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, offline: true })
    const capture = async name => {
      assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth && main.scrollWidth <= main.clientWidth), true)
      if (out) await page.screenshot({ path: resolve(out, name + '-' + width + '.png') })
    }
    page.on('pageerror', e => errors.push(e.message))
    page.on('request', req => { if (!req.url().startsWith('file:')) errors.push(req.url()) })
    await page.goto(file)
    assert.deepEqual(errors, [])
    const search = page.locator('#search')
    await capture('search')
    await search.fill('热循环 关盖')
    assert.equal(await page.locator('#list a').count(), 1)
    await search.press('Enter')
    await page.waitForURL(/#ThermocyclerContext.close_lid$/)
    assert.equal(await page.locator('#detail h1').textContent(), 'close_lid')
    await capture('method')
    if (width <= 720) await page.locator('#back').click()
    await search.fill('ProtocolContext.rail_lights_on')
    await page.locator('#status').selectOption('subset')
    await page.locator('#list a').click()
    await page.locator('footer a').waitFor()
    assert.match(await page.locator('footer a').getAttribute('href'), /opentrons\/blob\/[0-9a-f]{40}\/api\/.*#L\d+$/)
    await page.reload()
    assert.equal(await page.locator('#detail h1').textContent(), 'rail_lights_on')
    if (width <= 720) await page.locator('#back').click()
    await search.fill('Well.has_tip.setter')
    await page.locator('#kind').selectOption('setter')
    await page.locator('#list a').click()
    await page.locator('#detail a[href="#Well.has_tip"]').click()
    await page.waitForURL(/#Well.has_tip$/)
    await page.goto(file + '#Liquid')
    await page.locator('#detail table').waitFor()
    assert.match(await page.locator('#detail').textContent(), /display_color/)
    await page.goto(file + '#ProtocolContext.load_module')
    await page.locator('#detail details summary').click()
    await capture('overload')
    await page.goto(file + '#InstrumentContext.starting_tip.setter')
    await page.locator('#detail h1').filter({ hasText: '.setter' }).waitFor()
    assert.match(await page.locator('#detail').textContent(), /object\.starting_tip = value/)
    await capture('setter')
    await page.goto(file + '#ProtocolContext.api_version')
    await page.locator('#detail a[href="#Dependencies.APIVersion"]').click()
    await page.waitForURL(/#Dependencies.APIVersion$/)
    assert.match(await page.locator('#detail').textContent(), /major/)
    await capture('dependency')
    const review = await page.evaluate(() => {
      const data = JSON.parse(document.getElementById('directory').textContent)
      const issues = []
      for (const m of data.members) {
        render(m.key)
        const text = document.getElementById('detail').innerText
        const hasRuntime = text.includes('开放接口 · ') && text.includes('完整声明 · ')
        if (hasRuntime !== (m.status === 'subset') || !text.includes(data.labels.status[m.status]) ||
          (m.status !== 'subset' && !text.includes('会被拒绝')) ||
          (m.scope && !text.includes(m.scope)) ||
          (data.audit[m.key]?.fullResult === 'mismatch' && !text.includes('差异定位'))) issues.push(m.key)
      }
      return issues
    })
    assert.deepEqual(review, [])
    await page.close()
  }
  assert.deepEqual(errors, [])
  console.log('Offline API docs: desktop and mobile search, links, filters, deep links and field types passed')
} finally { await browser.close() }
