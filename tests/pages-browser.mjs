import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { networkOnly } from './support/network-only.mjs'

const base = '/flex-simulator/'
const server = await preview({base, preview:{host:'127.0.0.1', port:0, open:false}})
let browser
try {
  browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
  const page = await browser.newPage({viewport:{width:720,height:480},reducedMotion:'reduce'})
  await networkOnly(page)
  const errors = [], urls = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', res => {
    const u = new URL(res.url())
    if (!/^https?:$/.test(u.protocol)) return
    urls.push(u.pathname)
    if (!u.pathname.startsWith(base) || res.status() >= 400) errors.push(res.url())
  })
  const url = server.resolvedUrls.local[0]
  assert.equal(new URL(url).pathname,base)
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000})
  await page.locator('[data-mode=show]').click()
  await page.locator('#session').waitFor()
  const scene = page.frames()[1]
  await scene.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length,undefined,{timeout:240000})
  assert.equal(urls.filter(path=>path.endsWith('.glb')).length,10)
  assert.ok(urls.some(path=>path.includes('/gallery-cover.')))
  await page.keyboard.press('c')
  await scene.waitForFunction(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/cards/')),undefined,{timeout:30000})
  assert.deepEqual(errors,[])
  console.log('Pages path OK, interactive and catalogue loaded',urls.length,'responses')
} finally {
  await browser?.close()
  await server.close()
}
