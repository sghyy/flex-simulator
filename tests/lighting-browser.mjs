import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { networkOnly } from './support/network-only.mjs'

const server = await createServer({server:{host:'127.0.0.1',port:0,watch:null,hmr:false,open:false}})
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  await server.listen()
  const page = await browser.newPage({viewport:{width:960,height:640},locale:'zh-CN',reducedMotion:'reduce'})
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  await networkOnly(page)
  await page.addInitScript(()=>{
    const gl = WebGL2RenderingContext.prototype
    const link = gl.linkProgram
    window.links = 0
    gl.linkProgram = function(program) {
      window.links++
      return link.call(this,program)
    }
  })
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({state:'hidden',timeout:150000})
  await page.waitForTimeout(600)
  const read = () => page.evaluate(()=>{
    const {device,renderer,frames,scene}=flexDebug
    const lamps=[]
    scene.traverseVisible(n=>{ if(n.parent?.name==='Flex cabin lighting' && n.isLight) lamps.push(n.intensity) })
    return {on:device.railLights,links:window.links,frames,lamps,gl:renderer.getContext().getError()}
  })
  const before=await read()
  assert.equal(before.on,true)
  assert.equal(before.lamps.length,3)
  assert.ok(before.lamps.every(n=>n>0))
  console.log('Initial programs',before.links)
  const entrance = await page.evaluate(()=>{
    const {entry,view,renderer,scene}=flexDebug
    const start = renderer.toneMappingExposure
    const mark = scene.getObjectByName('Opentrons wordmark')
    const label = flexDebug.machine.root.getObjectByName('HMI_LABEL_WORDMARK')
    const target = view.controls.target
    entry.start('show',false)
    entry.apply(100,target,true)
    entry.restore()
    const dark = renderer.toneMappingExposure
    entry.finish()
    return {start,dark,end:renderer.toneMappingExposure,logo:!!mark && mark.geometry === label.geometry}
  })
  assert.ok(entrance.logo)
  assert.equal(entrance.end,entrance.start)
  // Reduced motion skips lighting as well as movement.
  assert.equal(entrance.dark,entrance.start)
  for(const on of [false,true,false,true]){
    const last=await read()
    await page.evaluate(()=>{
      const {screen}=flexDebug.machine
      screen.tap(956,60)
      screen.tap(741,507)
    })
    await page.waitForFunction(({on,frames})=>flexDebug.frames>frames &&
      !flexDebug.device.busy && flexDebug.device.railLights===on,{on,frames:last.frames})
    const after=await read()
    assert.deepEqual(after.lamps,on ? before.lamps : [0,0,0])
    assert.equal(after.links,before.links)
    assert.equal(after.gl,0)
    console.log('Rail switch',on,'new programs',after.links-before.links)
  }
  assert.deepEqual(errors,[])
} finally {
  await browser.close()
  await server.close()
}
