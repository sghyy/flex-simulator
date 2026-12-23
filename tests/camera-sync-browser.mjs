import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { uiOnly } from './support/ui-only.mjs'

const server=await createServer({server:{host:'127.0.0.1',port:4817,watch:null,hmr:false,open:false}})
await server.listen()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try {
  const context=await browser.newContext({viewport:{width:1200,height:720},reducedMotion:'reduce'})
  const page=await context.newPage()
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.setDefaultTimeout(60000)
  await uiOnly(page)
  const url=server.resolvedUrls.local[0]
  const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('flex-simulator.odd.v1')))
  let frame
  const find=s=>frame.locator(s)
  const field=k=>find('[data-camera-key="'+k+'"]')
  const level=(k,n)=>field(k).locator('[data-value="'+n+'"]')
  const done=async()=>{
    await find('.deck-controls .primary').click()
    await find('.deck-controls').waitFor({state:'detached'})
  }
  async function load(mode){
    await page.goto(url)
    await page.locator('[data-mode='+mode+']').click()
    if(mode==='replay')await page.locator('.start-replay').click()
    await page.locator('#session').waitFor()
    frame=page.frames()[1]
    await frame.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length)
    console.log(mode,'ready')
  }
  await load('show')
  const pose=()=>frame.evaluate(()=>[...flexDebug.camera.position.toArray(),...flexDebug.camera.quaternion.toArray()])
  const first=await pose()
  await find('[data-view=onboard]').click()
  assert.ok(!await field('camera').isChecked())
  await field('camera').check()
  await field('live').check()
  await field('recoveryImage').check()
  for(const [k,n] of Object.entries({zoom:2,brightness:25,contrast:75,saturation:0}))await level(k,n).click()
  await done()
  assert.ok(await frame.evaluate(()=>flexDebug.view.locked))
  await find('[data-photo=onboard]').click()
  await find('.sr-preview img').waitFor()
  assert.equal(await find('.sr-preview-modes button').count(),0)
  const [file]=await Promise.all([page.waitForEvent('download'),find('[data-save-photo]').click()])
  await find('[data-close-photo]').click()
  await find('dialog.sr-preview').waitFor({state:'detached'})
  assert.equal(file.suggestedFilename(),'Flex-onboard.png')
  const png=await readFile(await file.path())
  assert.ok(Math.abs(png.readUInt32BE(16)/png.readUInt32BE(20)-16/9)<.005)
  await find('[data-exit-camera]').click()
  assert.deepEqual(await pose(),first)
  assert.ok(!await frame.evaluate(()=>flexDebug.view.locked))
  const fromShow=await stored()
  await load('lab')
  const onboard=await frame.evaluate(()=>{
    const s=flexDebug.machine.screen
    s.setLanguage('zh-CN')
    s.tap(720,60);s.scroll(930);s.tap(396,284)
    s.scroll(710);s.tap(386,534)
    return {key:s.pressKey,data:s.preferences.data}
  })
  assert.match(onboard.key,/CameraControls/)
  assert.deepEqual(onboard.data,fromShow)
  await frame.evaluate(()=>{
    const s=flexDebug.machine.screen
    s.tap(405,155);s.tap(425,352);s.tap(54,62)
    s.tap(463,253);s.tap(944,322)
  })
  assert.deepEqual(await stored(),{...fromShow,zoom:1.5,brightness:50})
  await load('replay')
  async function hud(title){
    const r=await frame.evaluate(t=>flexDebug.hud.regions().find(a=>a.title===t),title)
    assert.ok(r,title)
    await page.mouse.click(r.x,r.y)
  }
  await hud('Onboard camera')
  await frame.waitForFunction(()=>flexDebug.camera.near===.009)
  const zoom=await frame.evaluate(()=>{
    const c=flexDebug.camera
    return c.zoom*Math.tan(23*Math.PI/180)/Math.tan(c.fov*Math.PI/360)/Math.min(1,c.aspect/(16/9))
  })
  assert.ok(Math.abs(zoom-1.5)<1e-6)
  await hud('Camera settings')
  for(const [k,n] of Object.entries({zoom:1.5,brightness:50,contrast:75,saturation:0}))
    assert.equal(await level(k,n).getAttribute('aria-pressed'),'true')
  await find('[data-camera-reset]').click()
  await level('contrast',100).click()
  await done()
  assert.deepEqual(await stored(),{...fromShow,zoom:1,brightness:50,contrast:100,saturation:50})
  await page.setViewportSize({width:360,height:740})
  await load('show')
  await find('[data-view=onboard]').click()
  await find('[data-camera-settings]').click()
  assert.equal(await level('contrast',100).getAttribute('aria-pressed'),'true')
  for(const k of ['camera','live','recoveryImage'])assert.ok(await field(k).isChecked())
  assert.ok(await find('.deck-controls').evaluate(d=>d.scrollWidth<=d.clientWidth))
  const peer=await page.context().newPage()
  await peer.goto(url)
  await peer.evaluate(()=>{
    const key='flex-simulator.odd.v1'
    localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),camera:false}))
  })
  await peer.close()
  await field('live').waitFor({state:'hidden'})
  await done()
  await find('[data-view=onboard]').waitFor()
  assert.deepEqual(errors,[])
  console.log('Camera preferences, cropped photo, lab edits, replay zoom, mobile and cross-tab disable passed.')
} finally {
  await browser.close()
  await server.close()
}
