// Check the actual web bundle with a browser language opposite to the site's.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const target = process.argv[2]
assert.ok(['pages','cloudbase'].includes(target), 'Specify pages or cloudbase')
const cloud = target === 'cloudbase'
const base = cloud ? '/' : '/flex-simulator/'
const initial = cloud ? 'zh-CN' : 'en-US'
const other = cloud ? 'en-US' : 'zh-CN'
const server = await preview({base, preview:{host:'127.0.0.1',port:0,open:false}})
let browser
try {
  browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
  const page = await browser.newPage({locale:other})
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const click = name => page.getByText(name,{exact:true}).click()
  async function check(lang) {
    await page.locator('html[lang="'+lang+'"] #launch [data-mode=show]').waitFor()
    assert.equal(await page.locator('[data-mode=show] .name').textContent(),lang === 'zh-CN' ? '展厅' : 'Showroom')
    assert.equal(await page.title(),lang === 'zh-CN' ? 'Flex Simulator · 三维模拟器' : 'Flex Simulator · 3D simulator')
  }
  await page.goto(server.resolvedUrls.local[0])
  await check(initial)
  assert.equal(await page.evaluate(() => navigator.language),other)
  assert.equal(await page.evaluate(async () => new URL((await navigator.serviceWorker.ready).scope).pathname),base)
  await click(cloud ? 'English' : '简体中文')
  await check(other)
  await page.reload()
  await check(other)
  await click(cloud ? 'Settings' : '设置')
  await page.locator('[data-tab=data]').click()
  await click(cloud ? 'Reset to defaults' : '恢复默认')
  await click(cloud ? 'Save settings' : '保存设置')
  await check(initial)
  await click(cloud ? '设置' : 'Settings')
  const fields = page.locator('dialog select')
  assert.equal(await fields.nth(0).inputValue(), initial)
  assert.equal(await fields.nth(1).inputValue(), 'follow')
  await fields.nth(0).selectOption('auto')
  await fields.nth(1).selectOption(initial)
  await click(cloud ? '保存设置' : 'Save settings')
  await check(other)
  await page.reload()
  await check(other)
  await click(cloud ? 'Settings' : '设置')
  assert.equal(await fields.nth(0).inputValue(), 'auto')
  assert.equal(await fields.nth(1).inputValue(), initial)
  assert.deepEqual(errors, [])
  console.log(target, 'verified', initial, 'first visit, language switch, reload, reset, browser, device and worker scope')
} finally {
  await browser?.close()
  await server.close()
}
