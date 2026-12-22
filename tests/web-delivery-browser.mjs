import { networkOnly } from './support/network-only.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

// Use an actual browser cache. Playwright interception would disable it.
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({viewport:{width:720,height:480},reducedMotion:'reduce'})
  await networkOnly(page)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  page.on('response', res => { if (res.status() >= 400) errors.push(res.url()) })
  const url = server.resolvedUrls.local[0]
  for (const visit of ['cold', 'warm']) {
    await page.goto(url, {waitUntil:'domcontentloaded', timeout:120000})
    await page.locator('#load').waitFor({state:'hidden',timeout:240000})
    const result = await page.evaluate(() => {
      const end = performance.getEntriesByName('flex:interactive')[0].startTime
      const resources = performance.getEntriesByType('resource').filter(r =>
        r.name.startsWith(location.origin + '/') && r.startTime < end)
      const entries = [...performance.getEntriesByType('navigation'), ...resources]
      const sum = key => entries.reduce((n,e) => n + e[key], 0)
      return {
        transfer: sum('transferSize'), encoded: sum('encodedBodySize'), raw: sum('decodedBodySize'),
        cached: resources.filter(r => r.transferSize === 0 && r.decodedBodySize > 0).length,
        downloaded: resources.filter(r => r.transferSize > 0).map(r => new URL(r.name).pathname),
        urls: resources.map(r => new URL(r.name).pathname),
      }
    })
    const {urls,downloaded,...sizes} = result
    console.log(visit,sizes)
    if (visit === 'warm') console.log('Re-fetched resources',downloaded)
    assert.equal(urls.filter(u=>u.includes('/occlusion.')).length,4)
    assert.deepEqual(errors,[])
    assert.equal(urls.filter(u => u.endsWith('.glb')).length,10)
    assert.ok(urls.some(u=>u.includes('/mod-trash.')))
    assert.ok(!urls.some(u=>/\/(lab[-.]|mould-|cards\/)/.test(u)))
    for (const path of urls.filter(u=>u.startsWith('/models/')))
      assert.match(path,/\.[a-f0-9]{20}\.[a-z]+$/)
    if (visit === 'cold') {
      assert.ok(result.raw > 30000000 && result.transfer < 25000000)
    } else {
      assert.ok(result.cached >= 10 && result.transfer < 1000000)
    }
    await page.goto('about:blank')
  }
} finally {
  await browser?.close()
  await server.close()
}
