import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const capture = process.env.FLEX_INSPECT_CAPTURE
if (capture) await mkdir(capture,{recursive:true})
const server = await createServer({server:{host:'127.0.0.1',port:0,watch:null,hmr:false}})
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  await server.listen()
  const page = await browser.newPage({viewport:{width:1480,height:960}})
  page.setDefaultTimeout(55000)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({state:'hidden',timeout:150000})
  const panel = page.locator('#motion-inspector')
  const el = id=>panel.locator('#'+id)
  const press = ()=>page.keyboard.press('Control+Alt+m')
  const snap = ()=>page.evaluate(()=>JSON.stringify(flexDebug.state))
  const before = await snap()
  await press()
  await el('sample').click()
  await el('active').waitFor({state:'visible',timeout:75000})
  await el('device').selectOption('preview-lid')
  await el('filter').fill('openLid')
  assert.notEqual(await el('clip').inputValue(),'')
  assert.ok(await el('clip').locator('option').count()>=2)
  await el('clip').selectOption({index:1})
  assert.ok(await el('events').isEnabled())
  await el('events').selectOption({index:1})
  if (capture) await page.screenshot({path:join(capture,'inspector-first.png')})
  await page.waitForFunction(()=>flexDebug.playback.current?.clock.cue.command.commandType==='thermocycler/openLid')
  const now=()=>page.evaluate(()=>flexDebug.playback.current.clock.time)
  const start=await now()
  await el('next').click()
  assert.ok(Math.abs((await now())-start-1000/60)<1e-5)
  await el('back').click()
  assert.ok(Math.abs((await now())-start)<1e-5)
  for (const flag of ['axes','bounds','trace','loop']) await el(flag).check()
  await el('slow').click()
  await page.waitForFunction(()=>flexDebug.playback.current.clock.speed===.25)
  await page.waitForFunction(()=>flexDebug.scene.getObjectByName('motion-inspector-overlay')?.children.every(c=>c.visible))
  await el('last').click()
  const end=await now()
  assert.ok(end>start)
  await el('rate').selectOption('0.5')
  await el('first').click()
  await page.evaluate(()=>{
    window.visits=0
    let prior=0
    function observe(){
      const {time}=flexDebug.playback.current.clock
      if (time<prior) window.visits++
      prior=time
      if (window.visits<1) requestAnimationFrame(observe)
    }
    observe()
  })
  await el('play').click()
  await page.waitForFunction(()=>window.visits>=1)
  await el('loop').uncheck()
  await page.waitForFunction(()=>!flexDebug.playback.current.clock.playing)
  assert.equal(await now(),end)
  if (capture) await page.screenshot({path:join(capture,'inspector.png')})
  await press()
  await page.waitForFunction(()=>!flexDebug.playback.active && !flexDebug.scene.getObjectByName('motion-inspector-overlay'))
  assert.equal(await snap(),before)
  // A pre-existing preview remains open after inspecting it.
  await page.evaluate(async()=>{
    const data={commands:[{id:'light',commandType:'setRailLights',params:{on:true},result:{}}]}
    await flexDebug.playback.open(new File([JSON.stringify(data)],'lighting.json'))
    flexDebug.playback.current.clock.setSpeed(2)
    flexDebug.playback.jump(33)
  })
  await press()
  await el('last').click()
  await el('close').click()
  assert.deepEqual(await page.evaluate(()=>{
    const {clock}=flexDebug.playback.current
    return [clock.time,clock.speed,clock.previewEnd??null,clock.playing]
  }),[33,2,null,false])
  await page.evaluate(()=>flexDebug.playback.close())
  assert.equal(await snap(),before)
  assert.deepEqual(errors,[])
  console.log('Inspector passed: filters, stepping, overlays, speed, looping, preview rollback and existing replay restore.')
} finally {
  await browser.close()
  await server.close()
}
