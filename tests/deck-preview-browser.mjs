import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'

const out=process.env.FLEX_PANEL_CAPTURE
if(out)mkdirSync(out,{recursive:true})
const server=await createServer({server:{host:'127.0.0.1',port:5398,watch:null,hmr:false,open:false}})
await server.listen()
let browser
try{
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
  const p=await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:900},reducedMotion:'reduce'})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',e=>{if(e.type()==='error'||/GL_INVALID/.test(e.text()))errors.push(e.text().slice(0,160))})
  await p.goto(server.resolvedUrls.local[0])
  await p.locator('#load').waitFor({state:'hidden',timeout:120000})
  const idle=async()=>p.waitForFunction(()=>!flexDebug.menu.busy&&!flexDebug.menu.switching&&!flexDebug.view.transitioning&&!flexDebug.flex.engine.busy,undefined,{timeout:90000}).catch(async error=>{
    console.error(errors,await p.evaluate(()=>[flexDebug.menu.switching,flexDebug.menu.busy,flexDebug.view.transitioning,
      flexDebug.flex.engine.busy,flexDebug.machine.screen.pressKey,flexDebug.flex.engine.history.slice(-1)]))
    throw error
  })
  await idle()
  await p.evaluate(()=>{if(flexDebug.menu.environment!=='lab')flexDebug.actions.environment('lab')})
  await idle()
  const send=async fn=>p.evaluate(fn)
  const shot=async name=>{
    const data=await send(()=>flexDebug.machine.screen.canvas.toDataURL())
    if(out) writeFileSync(resolve(out,name+'.png'),Buffer.from(data.split(',')[1],'base64'))
  }
  const before=await send(()=>{
    const {flex,machine:{screen:s}}=flexDebug
    window.snapshot=()=>JSON.stringify({assembly:flex.assembly,history:flex.engine.history.length})
    s.setLanguage('zh-CN')
    s.tap(720,60)
    s.scroll(930)
    s.tap(396,284)
    return window.snapshot()
  })
  const key=()=>send(()=>JSON.parse(flexDebug.machine.screen.pressKey))
  assert.ok((await key()).includes('CameraPreferences'),JSON.stringify(await key()))
  await send(()=>{
    const s=flexDebug.machine.screen
    s.tap(910,260);s.scroll(710);s.tap(386,534)
  })
  assert.ok((await key()).includes('CameraControls'),JSON.stringify(await key()))
  await send(()=>flexDebug.machine.screen.tap(880,57))
  await p.waitForFunction(()=>!JSON.parse(flexDebug.machine.screen.pressKey).includes('waiting'))
  await shot('deck-camera')
  assert.ok((await key()).includes('preview'),JSON.stringify(await key()))
  const colors=await send(()=>{
    const ctx=flexDebug.machine.screen.canvas.getContext('2d')
    const pixels=ctx.getImageData(112,100,800,450).data
    const colors=new Set()
    for(let i=0;i<pixels.length;i+=16)colors.add(pixels[i]*65536+pixels[i+1]*256+pixels[i+2])
    return colors.size
  })
  assert.ok(colors>500,'Empty deck rendering')
  await send(()=>{
    const s=flexDebug.machine.screen
    s.tap(902,60);s.tap(55,55);s.tap(55,55)
    s.tap(953,56);s.tap(741,493)
  })
  await idle()
  assert.equal(await send(()=>flexDebug.flex.engine.railLights),false)
  await send(()=>{const s=flexDebug.machine.screen;s.tap(954,66);s.tap(758,495)})
  await idle()
  assert.equal(await send(()=>flexDebug.flex.engine.railLights),true)
  assert.deepEqual(await send(()=>flexDebug.flex.engine.history.slice(-2).map(x=>x.commandType)),['setRailLights','setRailLights'])
  assert.deepEqual(await send(()=>JSON.parse(window.snapshot()).assembly),JSON.parse(before).assembly)
  assert.equal(await send(()=>JSON.parse(window.snapshot()).history),JSON.parse(before).history+2)
  assert.deepEqual(errors,[])
  console.log('3D preview and two light operations passed',colors,'sampled colors')
}finally{
  await browser?.close()
  await server.close()
}
