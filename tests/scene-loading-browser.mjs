// Hold the engine request to inspect the transition independently of WebGL speed.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server=await createServer({server:{host:'127.0.0.1',port:4835,watch:null,hmr:false,open:false}})
await server.listen()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  const errors=[],requests=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>requests.push(r.url()))
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'connection',{value:{effectiveType:'4g',saveData:false}})
    const full=Element.prototype.requestFullscreen
    window.fullRequests=0
    Element.prototype.requestFullscreen=function(opts){
      window.fullRequests++
      if(window.blockFullscreen)return Promise.reject(new DOMException('Denied','NotAllowedError'))
      return full.call(this,opts)
    }
    const animate=Element.prototype.animate
    window.expansions=0
    Element.prototype.animate=function(...args) {
      if (this.id==='session') window.expansions++
      return animate.apply(this,args)
    }
  })
  let unblock
  await page.route('**/src/runtime.ts*',async route=>{
    await new Promise(resolve=>{unblock=resolve})
    await route.abort().catch(()=>{})
  })
  await page.goto(server.resolvedUrls.local[0])
  const cards=page.locator('#launch img')
  await cards.first().waitFor()
  const images=await cards.evaluateAll(async cards=>{
    await Promise.all(cards.map(img=>img.decode()))
    return cards.map(img=>img.currentSrc)
  })
  assert.equal(new Set(images).size,3)
  const sizes=await cards.evaluateAll(nodes=>nodes.map(img=>[img.naturalWidth,img.naturalHeight]))
  assert.ok(sizes.every(([w,h])=>w>=1920 && h>=1080))
  const capture=async name=>{
    if (process.env.FLEX_SCENE_SHOTS) await page.screenshot({path:process.env.FLEX_SCENE_SHOTS+'/'+name+'.png'})
  }
  const extra = /studio-(show|lab|replay)-[23](-[a-zA-Z-]+)?\.webp$/
  assert.ok(!requests.some(url=>extra.test(url)))
  await capture('menu')
  await page.locator('[data-mode=lab]').hover()
  assert.equal(await page.locator('#launch').getAttribute('data-preview'),'lab')
  await page.locator('[data-mode=replay]').focus()
  assert.equal(await page.locator('#launch').getAttribute('data-preview'),'replay')
  const cursor=await page.locator('[data-mode=show]').evaluate(el=>getComputedStyle(el).cursor)
  assert.match(cursor,/pointer$/)
  assert.equal(await page.locator('#session').count(),0)
  for(const [i,mode] of ['show','lab','replay'].entries()){
    if (i===1) {
      await page.getByText('简体中文',{exact:true}).click()
      await page.emulateMedia({reducedMotion:'reduce'})
      await page.setViewportSize({width:360,height:740})
      await capture('mobile')
    }
    if(i===2) {
      await page.setViewportSize({width:720,height:360})
      await page.evaluate(()=>{window.blockFullscreen=true})
      await capture('landscape')
    }
    await page.locator('[data-mode='+mode+']').click()
    if(i===2) {
      await page.locator('.protocol-row').first().click()
      await page.locator('.start-replay').click()
    }
    const frame=page.frameLocator('#session')
    const loader=frame.locator('#load.cinematic')
    await loader.waitFor()
    assert.equal(await page.evaluate(()=>window.fullRequests),i+1)
    if(i<2) await page.waitForFunction(()=>document.fullscreenElement?.id==='session',undefined,{timeout:6000})
    else assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false)
    assert.equal(await loader.locator('h1').innerText(),['Showroom','实验室','协议回放'][i])
    assert.equal(await loader.locator('#phase').innerText(),'01/06')
    assert.equal(await loader.locator('progress').getAttribute('value'),null)
    const art=loader.locator('.scene-art')
    assert.equal(await art.locator('img').first().evaluate(img=>img.src),images[i])
    assert.equal(await page.evaluate(()=>window.expansions),1)
    assert.ok(await loader.evaluate(el=>{
      const rect=s=>el.querySelector(s).getBoundingClientRect()
      return rect('.identity').bottom < rect('.preparation').top &&
        rect('.preparation').bottom<=innerHeight && rect('.identity').right<=innerWidth && rect('.preparation').right<=innerWidth
    }))
    if (i===2) assert.match(await loader.locator('.recording').innerText(),/Universal Lab Demo.+826 步/)
    await capture(mode)
    if (process.env.FLEX_SCENE_SHOTS && i>0) {
      const current = page.viewportSize()
      await page.setViewportSize({width:1440,height:900})
      await capture(mode+'-wide')
      await page.setViewportSize({width:390,height:844})
      await capture(mode+'-tall')
      await page.setViewportSize(current)
    }
    if (!i) {
      const tip=loader.locator('.scene-tip')
      const first=await tip.innerText()
      await tip.filter({hasNotText:first}).waitFor({timeout:15000})
      for (const n of ['2','3-en-US']) {
        const still=art.locator('img[src$="studio-show-'+n+'.webp"]')
        await still.waitFor({timeout:15000})
        await still.evaluate(img=>Promise.all(img.getAnimations().map(a=>a.finished)))
        assert.equal(await still.evaluate(img=>img.naturalWidth),2560)
        await capture('show-'+n)
      }
    } else {
      assert.ok(!requests.some(url=>url.includes('studio-'+mode+'-')))
    }
    assert.ok(unblock)
    if (i===2) {
      unblock()
      await loader.locator('#retry').waitFor()
      assert.equal(await loader.locator('#retry').innerText(),'重新加载')
    }
    await frame.locator('#pause-trigger').click()
    await page.locator('#session').waitFor({state:'detached'})
    await page.waitForFunction(()=>!document.fullscreenElement)
    unblock()
    unblock=undefined
    assert.equal(await page.locator('#launch').evaluate(el=>el.inert),false)
  }
  // Test other modes independently of clock speed, including a missing image.
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.route('**/studio-show-2.webp',r=>r.abort())
  await page.addInitScript(()=>{
    const interval=window.setInterval
    window.setInterval=function(fn,ms,...args){
      if(ms===5000) window.nextScene=fn
      return interval.call(window,fn,ms===5000?60000:ms,...args)
    }
  })
  await page.getByText('设置',{exact:true}).click()
  await page.getByLabel('进入场景时自动全屏').uncheck()
  await page.getByText('保存设置').click()
  await page.locator('[data-mode=show]').click()
  for(const mode of ['show','lab','replay']){
    if(mode!=='show') await page.locator('[data-mode='+mode+']').click()
    if(mode==='replay') {
      await page.locator('.protocol-row').first().click()
      await page.locator('.start-replay').click()
    }
    const frame=page.frameLocator('#session')
    const art=frame.locator('.scene-art')
    await art.waitFor()
    assert.equal(await page.evaluate(()=>window.fullRequests),3)
    if(mode==='lab') {
      await art.evaluate(async()=>{
        navigator.connection.saveData=true
        await window.nextScene()
        navigator.connection.saveData=false
        navigator.connection.effectiveType='3g'
        await window.nextScene()
        navigator.connection.effectiveType='4g'
        await window.nextScene()
      })
      assert.ok(!requests.some(url=>url.includes('studio-lab-')))
    }
    for(const n of [2,3,1]){
      await art.evaluate(()=>window.nextScene())
      const src=await art.locator('img').last().evaluate(img=>img.src)
      if(n===1 || (mode==='show' && n===2)) assert.equal(src,images[['show','lab','replay'].indexOf(mode)])
      else {
        const suffix = mode==='show' && n===3 ? '3-zh-CN' : n
        assert.ok(src.endsWith('/studio-'+mode+'-'+suffix+'.webp'),src)
        if(process.env.FLEX_SCENE_SHOTS){
          await art.locator('img').last().evaluate(img=>Promise.all(img.getAnimations().map(a=>a.finished)))
          for(const [width,height] of [[1440,900],[390,844]]){
            await page.setViewportSize({width,height})
            await capture(mode+'-'+suffix+'-'+width)
          }
        }
      }
    }
    await frame.locator('#pause-trigger').click()
    await page.locator('#session').waitFor({state:'detached'})
    unblock?.()
    unblock=undefined
  }
  assert.ok(!requests.some(url=>url.endsWith('.glb')))
  assert.deepEqual(errors,[])
  console.log('Nine mode images, failed image fallback, slow network, data saver, localized tips, pointer and focus, fullscreen, refusal, opt-out, reduced motion, cancellation and load failure passed.')
} finally {
  await browser.close()
  await server.close()
}
