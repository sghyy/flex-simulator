import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { uiOnly } from './support/ui-only.mjs'
import { screenPosition } from './screen-touch.mjs'

const server=await createServer({server:{host:'127.0.0.1',port:4815,watch:null,hmr:false,open:false}})
await server.listen()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try {
  const page=await browser.newPage({viewport:{width:1120,height:740},hasTouch:true,reducedMotion:'reduce'})
  page.setDefaultTimeout(90000)
  await uiOnly(page)
  const errors=[]
  page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)})
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('[data-mode=lab]').waitFor()
  // Seed the same origin's recording store before the lab creates its session.
  const [imported,practice]=await page.evaluate(async()=>{
    const {createLibrary}=await import('/src/flex/playback/library.ts')
    const lib=createLibrary()
    const source={robotType:'Flex',metadata:{protocolName:'Display lights'},commands:[
      {id:'lights',commandType:'setRailLights',params:{on:true},result:{},status:'succeeded'}]}
    const {entry}=await lib.importFile(new File([JSON.stringify(source)],'display.json'))
    const {showcase}=await import('/tests/fixtures/showcase.ts')
    const demo=await lib.importFile(new File([JSON.stringify(showcase.source)],showcase.filename))
    return [entry.id,demo.entry.id]
  })
  await page.locator('[data-mode=lab]').click()
  await page.locator('#session').waitFor()
  const frame=page.frames()[1]
  await frame.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length)
  const guide=frame.locator('dialog.lab-guide')
  const named=name=>frame.locator('dialog[open]').getByText(name,{exact:true})
  const guideOpen=async(touch=false)=>{
    const b=await frame.evaluate(()=>flexDebug.hud.regions().find(r=>r.title==='Lab guide'))
    assert.ok(b,'Lab guide control')
    if(touch) await page.touchscreen.tap(b.x,b.y)
    else await page.mouse.click(b.x,b.y)
    await guide.waitFor({timeout:6000})
  }
  const step=async name=>{
    try {await frame.waitForFunction(value=>flexDebug.machine.screen.instrumentStep===value,name,{timeout:18000})}
    catch(e){console.log('Expected',name,'actual',await frame.evaluate(()=>flexDebug.machine.screen.instrumentStep));throw e}
  }
  const tap=(x=900,y=522)=>frame.evaluate(([x,y])=>flexDebug.machine.screen.tap(x,y),[x,y])
  const idle=()=>frame.waitForFunction(()=>!flexDebug.menu.busy&&!flexDebug.menu.installation&&!flexDebug.view.transitioning)
  const layout=()=>frame.evaluate(()=>JSON.stringify([flexDebug.menu.state,flexDebug.menu.stock]))
  const original=await layout()
  assert.equal(await frame.evaluate(()=>flexDebug.playback.onboard.start('universal')),false)
  assert.equal(await frame.evaluate(()=>flexDebug.playback.previewEntry('universal','simulate')),false)
  assert.equal(await layout(),original)
  for(const [width,height] of [[360,740],[720,360],[1120,740]]){
    await page.setViewportSize({width,height})
    await frame.waitForFunction(w=>innerWidth===w,width)
    await frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    await guideOpen(width<800)
    assert.match(await guide.innerText(),/Missing/)
    assert.equal(await guide.locator('select').inputValue(),'universal')
    assert.equal(await guide.getByText('Review setup',{exact:true}).count(),0)
    assert.equal(await guide.evaluate(e=>e.scrollWidth<=e.clientWidth+1 && e.querySelector('.lab-checklist').clientHeight>=90),true)
    await page.keyboard.press('Escape')
    await guide.waitFor({state:'detached'})
  }
  console.log('Factory layout blocked. Guide controls verified across desktop, mobile and landscape.')
  await guideOpen()
  const recording=guide.locator('select')
  await recording.selectOption(imported)
  assert.equal(await named('Review setup').count(),1)
  assert.equal(await layout(),original)
  await named('Open deck →').click()
  await idle()
  assert.equal(await frame.evaluate(()=>JSON.parse(flexDebug.machine.screen.pressKey)[1]),'Deck')
  await guideOpen()
  assert.equal(await recording.inputValue(),imported)
  await recording.selectOption(practice)
  assert.equal(await named('Review setup').count(),0)
  await named('Back to lab').click()
  console.log('Same-origin recording, selection changes and deck navigation verified.')
  const file=async(action,confirm)=>{
    await frame.locator('#pause-trigger').click()
    await named(action).click({timeout:10000})
    await named(confirm).click({timeout:6000})
    await frame.locator('dialog.flex-ui').first().waitFor({state:'detached'})
    await idle()
  }
  await file('Save layout','Save')
  await guideOpen()
  await named('Set up instruments').click()
  await idle()
  const mount=await screenPosition(frame,500,380)
  assert.ok(mount,'gripper mount in reach on display')
  await page.mouse.click(mount.x,mount.y)
  for(const name of ['before','mount','attached','frontPin','rearPin','storePin','calibrated']){
    await step(name)
    await tap()
  }
  await step(null)
  await idle()
  assert.equal(await frame.evaluate(()=>flexDebug.menu.state.extension?.part),'grip')
  const installed=await layout()
  console.log('Guided installation committed. Checking the same recording again.')
  await guideOpen()
  assert.equal(await guide.locator('.attention').count(),0)
  await named('Review setup').click()
  await idle()
  assert.equal(await frame.evaluate(()=>flexDebug.playback.active),false)
  const start=await screenPosition(frame,934,82)
  assert.ok(start,'Start reachable on device')
  await page.mouse.click(start.x,start.y)
  await frame.waitForFunction(()=>!!flexDebug.playback.current,null,{timeout:18000})
  assert.equal(await frame.evaluate(()=>flexDebug.playback.controlsVisible),false)
  assert.equal(await frame.evaluate(()=>flexDebug.hud.regions().some(r=>r.title==='Lab guide')),false)
  await frame.evaluate(()=>flexDebug.playback.onboard.cancel())
  await idle()
  assert.equal(await layout(),installed)
  await file('Load saved layout','Load')
  assert.equal(await frame.evaluate(()=>!!flexDebug.menu.state.extension),false)
  await guideOpen()
  assert.match(await guide.innerText(),/Missing/)
  assert.equal(await frame.evaluate(()=>flexDebug.playback.onboard.start('universal')),false)
  assert.deepEqual(errors,[])
  console.log('Onboard start and cancel, explicit save/restore and invalidation passed.')
} finally {
  await browser.close()
  await server.close()
}
