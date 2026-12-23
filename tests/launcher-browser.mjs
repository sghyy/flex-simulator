import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { uiOnly } from './support/ui-only.mjs'
import { readFileSync } from 'node:fs'

const outDir = process.env.FLEX_DIST || 'dist'
const html = readFileSync(outDir + '/index.html','utf8')
const base = JSON.parse(html.match(/const \{entry, cover, release\} = (.+)/)[1]).entry.split('assets/')[0]
const server = await preview({base, build:{outDir},preview:{host:'127.0.0.1',port:4810}})
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  const page = await browser.newPage({viewport:{width:960,height:600},reducedMotion:'reduce'})
  page.setDefaultTimeout(120000)
  await uiOnly(page)
  await page.addInitScript(()=>{
    const get = HTMLCanvasElement.prototype.getContext
    window.glContexts = new Set()
    HTMLCanvasElement.prototype.getContext = function(kind,...rest){
      const ctx = get.call(this,kind,...rest)
      if(kind.startsWith('webgl') && ctx) window.glContexts.add(ctx)
      return ctx
    }
  })
  const errors=[], paths=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.on('response',r=>{paths.push(new URL(r.url()).pathname);if(r.status()>=400)errors.push(r.url())})
  await page.goto(server.resolvedUrls.local[0])
  const show = page.locator('[data-mode="show"]')
  await show.waitFor()
  const stamp = await page.evaluate(()=>performance.timeOrigin)
  assert.equal(await page.evaluate(()=>window.glContexts.size),0)
  assert.ok(!paths.some(p=>/\.glb$|\/runtime-/.test(p)))
  for (const [width,height] of [[360,740],[720,360],[960,600]]) {
    await page.setViewportSize({width,height})
    assert.equal(await page.locator('#launch').evaluate(l=>l.scrollWidth<=l.clientWidth+1),true)
  }
  await page.getByText('简体中文').click()
  assert.match(await show.innerText(),/展厅/)
  await page.getByText('English',{exact:true}).click()
  await page.getByText('Settings',{exact:true}).click()
  const options = page.locator('dialog.options')
  await options.getByText('Graphics',{exact:true}).click()
  const preset = options.locator('select').first()
  assert.equal(await preset.inputValue(),'high')
  assert.equal(await preset.locator('option').count(),4)
  assert.equal(await options.locator('[data-key=fps]').inputValue(),'60')
  await options.locator('summary').click()
  await options.locator('[data-key=msaa]').selectOption('2')
  assert.equal(await preset.inputValue(),'custom')
  await page.keyboard.press('Escape')
  await options.waitFor({state:'detached'})
  await page.getByText('Settings',{exact:true}).click()
  await options.getByText('Graphics',{exact:true}).click()
  assert.equal(await preset.inputValue(),'high')
  await options.locator('[data-key=fps]').selectOption('30')
  await options.getByText('Save settings').click()
  await options.waitFor({state:'detached'})
  await page.locator('[data-mode="replay"]').click()
  await page.getByText(/Motion Showcase/).waitFor()
  assert.equal(await page.evaluate(()=>window.glContexts.size),0)
  assert.ok(!paths.some(p=>p.endsWith('.glb')))
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({state:'detached'})
  console.log('Launcher and library ready without WebGL or models', paths)
  const loops = Number(process.env.FLEX_LOOPS || 3)
  for(let i=0;i<loops;i++){
    const mode=['show','lab','replay'][i%3]
    const start=Date.now();console.log('Entering',mode)
    paths.length=0
    await page.locator('[data-mode="'+mode+'"]').click()
    if(mode==='replay')await page.getByText(/Motion Showcase/).click()
    await page.locator('#session').waitFor()
    const child=page.frames()[1]
    await child.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length)
    assert.equal(page.frames().length,2)
    const state=await child.evaluate(()=>({contexts:glContexts.size,heap:performance.memory.usedJSHeapSize,
      title:document.title,assets:performance.getEntriesByType('resource').filter(r=>r.name.includes('.glb')).length}))
    console.log(i+1,mode,Date.now()-start,state)
    assert.equal(state.contexts,1)
    if(mode==='show')assert.ok(!paths.some(p=>p.includes('/lab-')))
    await child.locator('#pause-trigger').click({timeout:8000})
    if (i === 0) {
      await child.locator('dialog.flex-ui').getByText('Settings',{exact:true}).click()
      const settings = child.locator('dialog.options')
      await settings.getByText('Graphics',{exact:true}).click()
      assert.equal(await settings.locator('[data-key=fps]').inputValue(),'30')
      await settings.getByText('Cancel').click()
      await child.locator('dialog.flex-ui').waitFor({state:'detached'})
      await child.locator('#pause-trigger').click()
    }
    await child.getByText('Resume',{exact:true}).click({timeout:8000})
    await child.locator('dialog.flex-ui').waitFor({state:'detached'})
    await page.keyboard.press('Escape')
    await child.getByText('Main menu',{exact:true}).click({timeout:8000})
    await child.getByText('Exit',{exact:true}).click()
    await page.locator('#session').waitFor({state:'detached'})
    if(await page.locator('dialog').count()){
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({state:'detached'})
    }
    assert.equal(page.frames().length,1)
    assert.equal(await page.evaluate(()=>performance.timeOrigin),stamp)
    assert.equal(await page.evaluate(()=>window.glContexts.size),0)
    assert.deepEqual(errors,[])
  }
}finally{await browser.close();server.httpServer.close()}
