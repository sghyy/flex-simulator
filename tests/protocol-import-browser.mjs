import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

const server = await createServer({server:{host:'127.0.0.1',port:4891}})
await server.listen()
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  const page = await browser.newPage({viewport:{width:375,height:690},locale:'en-US'})
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror', e=>errors.push(e.message))
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}})
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('[data-mode=replay]').click()
  await page.getByText('Import analysis JSON',{exact:true}).waitFor()
  await page.getByText('Import Python protocol',{exact:true}).click()
  const guide = page.locator('dialog.python-guide')
  assert.match(await guide.locator('a').getAttribute('href'), /releases\/latest$/)
  await guide.locator('summary').click()
  const copy = guide.locator('.command-row button')
  await copy.first().click()
  assert.match(await page.evaluate(()=>window.copied),/venv.*&&.*opentrons==10.1.0/)
  await copy.last().click()
  assert.match(await page.evaluate(()=>window.copied),/^if exist "analysis.json".*--json-output "analysis.json" "protocol.py"\)$/)
  assert.ok(await guide.evaluate(d=>d.scrollWidth<=d.clientWidth))
  await page.evaluate(()=>navigator.clipboard.writeText=async()=>{throw Error('unavailable')})
  await copy.last().click()
  assert.match(await guide.getByRole('status').innerText(),/Ctrl\+C/)
  await guide.getByText('Back to library').click()
  await page.locator('dialog[open]').evaluate(dialog=>{
    const dataTransfer=new DataTransfer()
    dataTransfer.items.add(new File(['text'],'unsafe & name.py'))
    dialog.dispatchEvent(new DragEvent('drop',{dataTransfer,cancelable:true}))
  })
  await guide.waitFor()
  assert.ok(!(await guide.innerText()).includes('unsafe'))
  assert.deepEqual(errors,[])
  console.log('Web library, CMD copy, fallback, mobile layout and Python drop passed')
} finally {await browser.close(); await server.close()}
