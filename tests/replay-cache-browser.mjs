// Run after build:pages or build:cloudbase. Count requests at the origin,
// including service worker fetches, independently of the browser HTTP cache.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { preview } from 'vite'
import { chromium } from 'playwright-core'
import { uiOnly } from './support/ui-only.mjs'

const html=readFileSync('dist/index.html','utf8')
const base=JSON.parse(html.match(/const \{entry, cover, release\} = (.+)/)[1]).entry.split('assets/')[0]
const server=await preview({base,preview:{host:'127.0.0.1',port:4853}})
const index=JSON.parse(readFileSync('src/flex/playback/directory.json','utf8'))
const first=index.find(row=>row.title==='Learn Python').id
const second=index.find(row=>row.title==='Learn Python with Protocol Designer').id
const files=[],covers=[]
server.httpServer.prependListener('request',req=>{
  const match=req.url.match(/\/assets\/(clip-[a-f0-9]{10}|pickup|reader|kapa|pierce|universal)-[\w-]+\.js$/)
  if(match)files.push(match[1])
  const cover=req.url.match(/\/assets\/still-(clip-[a-f0-9]{10}|pickup|reader|kapa|pierce|universal)-[\w-]+\.webp$/)
  if(cover)covers.push(cover[1])
})
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try {
  const phone=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}})
  await phone.goto(server.resolvedUrls.local[0])
  await phone.waitForFunction(()=>!!navigator.serviceWorker.controller)
  await phone.locator('[data-mode=replay]').tap()
  await phone.locator('.catalog nav button').last().tap()
  await phone.locator('.protocol-row').last().scrollIntoViewIfNeeded()
  assert.deepEqual(covers,[])
  for(const id of [first,second,first]){
    await phone.locator('[data-id='+id+']').tap()
    await phone.locator('.recording > img').evaluate(async img=>{await img.decode()})
    await phone.locator('.back-list').tap()
  }
  assert.deepEqual(covers,[first,second])
  assert.deepEqual(files,[])
  await phone.close()
  console.log('Only selected stills requested on mobile. Returning to a recording reused its still.')
  const page=await browser.newPage({reducedMotion:'reduce'})
  await uiOnly(page)
  page.setDefaultTimeout(90000)
  const cdp=await page.context().newCDPSession(page)
  for(const [i,id] of [first,first,second].entries()){
    await cdp.send('Network.clearBrowserCache')
    await page.goto(server.resolvedUrls.local[0])
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
    await page.locator('[data-mode=replay]').click()
    await page.locator('.catalog nav button').last().click()
    await page.locator('[data-id='+id+']').click()
    const styles=page.locator('.record-options')
    if(!i){
      await styles.locator('select').first().selectOption('true')
      await styles.locator('select').nth(1).selectOption('low')
      await styles.locator('[data-style=flat]').click()
      await styles.locator('select').last().selectOption('true')
    }
    assert.deepEqual(files,i?[first]:[])
    await page.locator('.start-replay').click()
    await page.locator('#session').waitFor()
    const child=page.frames()[1]
    await child.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length || document.querySelector('#retry:not([hidden])'))
    assert.equal(await child.locator('#retry').isVisible(),false,await child.locator('#status').innerText())
    assert.deepEqual(files,i===2?[first,second]:[first])
    const look=await page.locator('#session').evaluate(frame=>frame.flexSession.look.value)
    assert.deepEqual([look.style,look.opaque,look.tier],i===2?['original',false,undefined]:['flat',true,'low'])
    console.log(id,'origin downloads to date:',files)
  }
} finally {await browser.close();await server.close()}
