import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'vite'
import { networkOnly } from './support/network-only.mjs'
import { chromium } from 'playwright-core'

// Display-only fixture. No pipetting, sample handling or hardware API.
const file = {
  robotType: 'Flex', metadata: {protocolName: 'Indicator study'},
  commands: [
    {commandType:'loadModule',params:{model:'temperatureModuleV2',location:{slotName:'D1'}},
      result:{moduleId:'t',model:'temperatureModuleV2'}},
    {commandType:'temperatureModule/setTargetTemperature',params:{moduleId:'t',celsius:63},result:{}},
    {commandType:'waitForDuration',params:{seconds:6},result:{}},
    {commandType:'setRailLights',params:{on:false},result:{}},
    {commandType:'waitForDuration',params:{seconds:2},result:{}},
    {commandType:'setRailLights',params:{on:true},result:{}},
    {commandType:'waitForDuration',params:{seconds:2},result:{}},
  ],
}
const out=process.env.FLEX_LAMP_CAPTURE
if(out)mkdirSync(out,{recursive:true})
test('light ownership and LCD projection in a real Flex scene', async t=>{
  const server=await createServer({server:{host:'127.0.0.1',port:0,watch:null,hmr:false,open:false}})
  t.after(()=>server.close())
  await server.listen()
  const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1280,height:800}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,220))})
  await networkOnly(page)
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({state:'hidden',timeout:110000})
  await page.waitForTimeout(2300)
  const state=()=>page.evaluate(()=>{
    const {machine:m,playback:p,scene,renderer,frames}=flexDebug
    const led=m.root.getObjectByName('R128_STATUS_LUMINOUS_CORE').material
    const module=m.root.getObjectByName('THERMAL_STATUS_STRIP_MESH')
    const lcd=m.root.getObjectByName('SIMULATED_TEMPERATURE')
    const rails=[]
    scene.traverseVisible(n=>{if(n.parent?.name==='Flex cabin lighting'&&n.isLight&&n.intensity>0)rails.push(n.name||n.type)})
    return {front:led.emissive.getHexString(),brightness:led.emissiveIntensity,rails,
      module:module?.material.emissive.getHexString(),lcd:lcd?.userData.simulatedCelsius,
      progress:p.current?.clock.time,status:p.onboard.run()?.status,frames,gl:renderer.getContext().getError()}
  })
  const shot=async name=>{
    await page.waitForTimeout(180)
    if(out)await page.screenshot({path:resolve(out,name+'.jpg'),quality:95})
  }
  const seek=ms=>page.evaluate(ms=>{
    const p=flexDebug.playback
    p.seek(ms/p.current.clock.duration)
  },ms)
  const baseline=await state()
  assert.equal(baseline.rails.length,3)
  assert.equal(baseline.front,'f1f5f5')
  await page.evaluate(async f=>{
    const p=flexDebug.playback
    await p.open(new File([JSON.stringify(f)],'indicators.json',{type:'application/json'}))
    if(!p.current || p.current.clock.cues.at(-1).issue)throw Error(p.current?.clock.cues.at(-1).issue||flexDebug.menu.message)
    p.showControls(false)
  },file)
  await page.waitForTimeout(1000)
  await seek(1590)
  const first=await state()
  assert.equal(first.lcd,38)
  assert.equal(first.module,'ff3021')
  await page.evaluate(()=>flexDebug.playback.toggle())
  assert.equal((await state()).front,'23f153')
  await page.evaluate(()=>flexDebug.playback.suspendForScrub())
  await seek(2590)
  const scrub=await state()
  assert.equal(scrub.front,'23f153')
  assert.equal(scrub.status,'running')
  assert.equal(scrub.lcd,48)
  await page.evaluate(()=>{flexDebug.playback.finishScrub(true);flexDebug.playback.onboard.toggle()})
  const paused=await state()
  assert.equal(paused.status,'paused')
  assert.equal(paused.front,'357bff')
  await shot('paused')
  await page.waitForFunction(()=>flexDebug.machine.root.getObjectByName(
    'R128_STATUS_LUMINOUS_CORE').material.emissiveIntensity<.16,undefined,{timeout:6000})
  const low=await state()
  assert.ok(Math.abs(paused.brightness-low.brightness)>.7)
  assert.equal(paused.lcd,low.lcd)
  assert.equal(paused.progress,low.progress)
  await page.evaluate(()=>flexDebug.machine.setStatusLights(false))
  assert.equal((await state()).brightness,0)
  await page.evaluate(()=>flexDebug.machine.setStatusLights(true))
  assert.equal((await state()).front,'357bff')
  await seek(1590)
  assert.equal((await state()).lcd,first.lcd)
  await seek(5900)
  await shot('lit')
  await seek(7400)
  const off=await state()
  assert.equal(off.rails.length,0)
  await shot('unlit')
  await seek(9600)
  assert.equal((await state()).rails.length,3)
  if(out){
    await page.evaluate(()=>{
      const {machine,camera,view,invalidate}=flexDebug
      const lcd=machine.root.getObjectByName('SIMULATED_TEMPERATURE')
      const target=view.controls.target
      lcd.getWorldPosition(target)
      target.x+=.002
      camera.position.copy(target)
      camera.position.x-=.019
      camera.position.y+=.085
      camera.lookAt(target)
      camera.updateMatrixWorld()
      invalidate()
    })
    await page.waitForTimeout(450)
    await shot('digits')
    await seek(90)
    await page.evaluate(()=>{
      const stream=flexDebug.renderer.domElement.captureStream(24)
      const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:3500000})
      const chunks=[]
      recorder.ondataavailable=e=>chunks.push(e.data)
      window.lampCapture=()=>new Promise(done=>{
        recorder.onstop=()=>{
          stream.getTracks().forEach(track=>track.stop())
          const reader=new FileReader()
          reader.onload=()=>done(reader.result.split(',')[1])
          reader.readAsDataURL(new Blob(chunks))
        }
        recorder.stop()
      })
      recorder.start()
      flexDebug.playback.toggle()
    })
    await page.waitForTimeout(1800)
    await page.evaluate(()=>flexDebug.playback.toggle())
    await page.waitForTimeout(2150)
    await page.evaluate(()=>flexDebug.playback.onboard.toggle())
    await page.waitForTimeout(2700)
    const data=await page.evaluate(()=>window.lampCapture())
    writeFileSync(resolve(out,'digits.webm'),Buffer.from(data,'base64'))
  }
  await page.evaluate(()=>flexDebug.playback.seek(1))
  const end=await state()
  assert.equal(end.front,'23f153')
  assert.equal(end.status,'completed')
  await page.evaluate(()=>flexDebug.playback.close())
  await page.waitForTimeout(500)
  const restored=await state()
  assert.equal(restored.front,baseline.front)
  assert.equal(restored.lcd,undefined)
  assert.deepEqual(restored.rails,baseline.rails)
  assert.equal(restored.gl,0)
  assert.deepEqual(errors,[])
  if(out)writeFileSync(resolve(out,'checks.json'),JSON.stringify({baseline,first,scrub,paused,low,off,end,restored},null,2))
})
