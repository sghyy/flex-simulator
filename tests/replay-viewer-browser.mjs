import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { uiOnly } from './support/ui-only.mjs'

const server = await createServer({server:{host:'127.0.0.1',port:4814,watch:null,hmr:false,open:false}})
await server.listen()
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  const page = await browser.newPage({viewport:{width:1120,height:700},reducedMotion:'reduce',hasTouch:true})
  page.setDefaultTimeout(90000)
  await uiOnly(page)
  const errors=[], paths=[]
  page.on('pageerror',e=>{ errors.push(e.message); console.error(e.message) })
  page.on('response',r=>{paths.push(new URL(r.url()).pathname);if(r.status()>=400) errors.push(r.url())})
  async function enter(label=/Universal Lab Demo/){
    await page.goto(server.resolvedUrls.local[0])
    await page.locator('[data-mode=replay]').click()
    await page.locator('.protocol-row').filter({hasText:label}).click()
    await page.locator('.start-replay').click()
    await page.locator('#session').waitFor()
    const frame=page.frames()[1]
    await frame.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length || document.querySelector('#retry:not([hidden])'))
    assert.equal(await frame.locator('#retry').isVisible(),false,await frame.locator('#status').innerText())
    return frame
  }
  const frame=await enter()
  async function click(title,touch=false){
    const r=await frame.evaluate(title=>{
      const all=flexDebug.hud.regions()
      const a=all.find(a=>a.title===title)
      if (!a || flexDebug.hud.hit(a.x,a.y)?.title!==title) throw Error(title+' missing or covered: '+all.map(a=>a.title))
      return a
    },title)
    if(touch) await page.touchscreen.tap(r.x,r.y)
    else await page.mouse.click(r.x,r.y)
  }
  const state=()=>frame.evaluate(()=>{
    const {director,playback,graphics,camera,preferences}=flexDebug
    const clock=playback.current.clock
    return {mode:director.mode,active:director.active,time:clock.time,speed:clock.speed,
      quality:graphics.getSettings().preset,global:preferences.forMode('show').getSettings(),playing:clock.playing,
      pose:[...camera.position.toArray(),...camera.quaternion.toArray()]}
  })
  const first=await state()
  assert.equal(first.mode,'auto')
  await page.waitForFunction(()=>document.fullscreenElement?.id==='session')
  await click('Exit full screen')
  await page.waitForFunction(()=>!document.fullscreenElement)
  await frame.waitForFunction(()=>flexDebug.hud.regions().some(r=>r.title==='Full screen'))
  await click('Full screen')
  await page.waitForFunction(()=>document.fullscreenElement?.id==='session')
  await frame.waitForFunction(()=>flexDebug.hud.regions().some(r=>r.title==='Exit full screen'))
  assert.equal((await state()).time, first.time)
  const labels=()=>frame.evaluate(()=>flexDebug.director.info)
  assert.equal(await labels(),true)
  await click('Playback controls')
  await click('3D labels')
  assert.equal(await labels(),false)
  await click('3D labels')
  await click('Close controls')
  assert.equal(await labels(),true)
  assert.ok(!first.playing && first.active)
  assert.equal(first.quality,'balanced')
  assert.ok(await frame.evaluate(()=>!!flexDebug.scene.getObjectByName('Playback backdrop')))
  await click('Onboard camera')
  const controls=frame.locator('dialog.deck-controls')
  await controls.locator('[data-camera-key=camera]').check()
  await controls.getByText('Done',{exact:true}).click()
  await controls.waitFor({state:'detached'})
  await frame.waitForFunction(()=>flexDebug.camera.near===.009)
  const onboard=await state()
  assert.equal(onboard.mode,'onboard')
  assert.notDeepEqual(first.pose,onboard.pose)
  const lens=await frame.evaluate(async()=>{
    const {deckPreviewCamera}=await import('/src/flex/visual/deckPreview.ts')
    const lens=deckPreviewCamera(flexDebug.machine.root)
    return [...lens.position.toArray(),...lens.quaternion.toArray()]
  })
  assert.deepEqual(onboard.pose,lens)
  await click('Next step')
  const step=await state()
  assert.ok(step.time>first.time)
  assert.deepEqual(step.pose,lens)
  await click('Hide controls')
  assert.ok((await state()).active)
  await click('Show controls')
  assert.equal((await state()).mode,'onboard')
  const panel=frame.getByRole('dialog',{name:'Playback settings'})
  const quality=panel.locator('select').first(), rate=panel.locator('select').last()
  await click('Playback quality')
  await panel.waitFor()
  assert.equal(await panel.locator('select').count(),2)
  assert.equal(await panel.locator('.looks').count(),0)
  await quality.selectOption('low')
  await page.keyboard.press('Escape')
  await panel.waitFor({state:'detached'})
  assert.equal((await state()).quality,'balanced')
  await click('Playback quality')
  await quality.selectOption('high')
  await rate.selectOption('2')
  await panel.getByText('Apply',{exact:true}).click()
  await panel.waitFor({state:'detached'})
  assert.deepEqual(await state(),{...step,quality:'high',speed:2})
  console.log('Onboard lens matches the model. Cancel/apply preserve playback and global settings.')
  for(const [width,height] of [[360,740],[720,360],[1120,700]]){
    await page.setViewportSize({width,height})
    await frame.waitForFunction(w=>innerWidth===w,width)
    await frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    const bad=await frame.evaluate(()=>flexDebug.hud.regions().filter(a=>
      a.x<0||a.x>=innerWidth||a.y<0||a.y>=innerHeight||flexDebug.hud.hit(a.x,a.y)?.title!==a.title))
    assert.deepEqual(bad,[])
    await click('Playback controls',true)
    const invalid=await frame.evaluate(()=>flexDebug.hud.regions().filter(a=>
      a.x<0 || a.x>=innerWidth || a.y<0 || a.y>=innerHeight || flexDebug.hud.hit(a.x,a.y)?.title!==a.title))
    assert.deepEqual(invalid,[])
    await click('Camera · Wide',true)
    assert.equal((await state()).mode,'robot')
    for(const [title,mode] of [['Top','top'],['Front','front'],['Left side','left'],['Right side','right']]){
      const before=await state()
      await click('Playback controls',true)
      await click('Camera · '+title,true)
      // Both side views have the same near plane. Wait for the camera frame,
      // not just the UI selection, and verify each eye is on the intended side.
      await frame.waitForFunction(m=>{
        const {camera:c,director:d}=flexDebug
        const p=c.position
        return d.mode===m && c.near===d.sectionNear &&
          ({top:p.y>3,front:p.z>2,left:p.x< -2,right:p.x>3})[m]
      },mode)
      const angle=await state()
      assert.equal(angle.time,before.time)
      assert.equal(angle.playing,before.playing)
      assert.notDeepEqual(angle.pose,before.pose)
      if(mode==='top'){
        await click('Hide controls')
        await frame.waitForFunction(()=>flexDebug.camera.view.offsetY===0 && !flexDebug.director.caption)
        assert.equal(await labels(),true)
        assert.deepEqual((await state()).pose,angle.pose)
        await click('Show controls')
        await frame.waitForFunction(()=>flexDebug.camera.view.offsetY>0)
      }
    }
    await click('Playback controls')
    await click('Camera · Onboard')
    assert.equal((await state()).mode,'onboard')
    await click('Playback quality',true)
    assert.ok(await panel.evaluate(d=>d.scrollWidth<=d.clientWidth+1))
    await panel.getByText('Cancel').click()
    await panel.waitFor({state:'detached'})
    console.log('Controls reachable at',width,height)
  }
  await click('Playback speed')
  assert.equal((await state()).speed,4)
  await click('Play')
  await frame.waitForFunction(t=>flexDebug.playback.current.clock.time>t,step.time)
  if ((await state()).playing) await click('Pause replay')
  // At 4× the pause can land in the first half-second protocol wait.
  // Check both the temporary LCD and the selected feed after scrubbing away.
  const timed=await frame.evaluate(()=>flexDebug.playback.current.clock.canSkipWait)
  if(timed){
    await frame.waitForFunction(()=>flexDebug.director.focused && flexDebug.camera.near===.007)
    assert.equal((await state()).mode,'onboard')
    assert.notDeepEqual((await state()).pose,lens)
  }else assert.deepEqual((await state()).pose,lens)
  const scrubY=await frame.evaluate(()=>{
    for(let y=innerHeight-40;y>0;y--)if(flexDebug.hud.scrubAt(innerWidth/2,y))return y-10
    throw Error('Missing timeline')
  })
  await page.mouse.move(260,scrubY)
  await page.mouse.down()
  await page.mouse.move(460,scrubY,{steps:3})
  await page.mouse.up()
  await frame.waitForFunction(()=>!flexDebug.director.focused && flexDebug.camera.near===.009)
  const sought=await state()
  assert.ok(sought.time>step.time && !sought.playing)
  assert.deepEqual(sought.pose,lens)
  await click('Playback speed') // 8×
  await click('Playback speed') // 0.25×
  assert.equal((await state()).speed,.25)
  await click('Play')
  await frame.waitForFunction(t=>flexDebug.playback.current.clock.time>t,sought.time)
  await click('Onboard camera')
  assert.equal((await state()).mode,'auto')
  await click('Onboard camera')
  await frame.waitForFunction(()=>flexDebug.camera.near===.009)
  assert.ok((await state()).playing)
  await click('Pause replay')
  assert.deepEqual((await state()).pose,lens)
  await click('Playback controls')
  await click('Set A')
  await click('Next step')
  await click('Playback controls')
  await click('Set B')
  await page.keyboard.press('r')
  const loop=()=>frame.evaluate(()=>{
    const {clock}=flexDebug.playback.current
    return [clock.loop,clock.reversed,flexDebug.playback.controlsVisible]
  })
  const [section,reverse]=await loop()
  assert.ok(section && reverse)
  await page.keyboard.press('h')
  assert.deepEqual(await loop(),[section,true,false])
  await page.keyboard.press('h')
  assert.deepEqual(await loop(),[section,true,true])
  assert.deepEqual((await state()).pose,lens)
  await click('Exit replay')
  await page.locator('.protocol-row').filter({hasText:/Universal Lab Demo/}).waitFor()
  const next=await enter(/KAPA · Library Quantification/)
  assert.deepEqual(await next.evaluate(()=>[flexDebug.graphics.getSettings().preset,flexDebug.preferences.forMode('lab').getSettings().preset,
    flexDebug.playback.current.clock.speed,flexDebug.director.mode]),['high','high',1,'auto'])
  for (const [label,id] of [[null,'kapa'],[/Pierce · BCA Protein Assay/,'pierce'],[/Partial Tip Pickup/,'pickup'],[/Plate Reader Demo/,'reader']]) {
    const selected=label?await enter(label):next
    const info=await selected.evaluate(()=>{
      const player=flexDebug.playback
      const duration=player.query.durationMs
      player.jump(duration)
      const end=player.current.clock.time
      player.jump(0)
      return {id:player.current.id,duration,end,start:player.current.clock.time}
    })
    assert.equal(info.id,id)
    assert.ok(info.duration>0 && info.duration===info.end && info.start===0)
    console.log(id,'verified seek to end and beginning')
  }
  assert.deepEqual(paths.filter(p=>p.endsWith('.hdr')),[])
  assert.deepEqual(errors,[])
  console.log('Fresh session retained playback quality only. No room HDR requests.')
} finally {
  await browser.close()
  await server.close()
}
