// Capture one paused built-in scene from a single camera, without HUD or image generation.
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { writeFileSync } from 'node:fs'
// Omit animation draws during loading. Only the final, paused frames are rendered.
const server=await createServer({server:{host:'127.0.0.1',port:4828,watch:null,hmr:false},plugins:[{
  name:'static-replay-capture',enforce:'pre',
  transform(code,id){
    if(id.endsWith('/src/app/replayLook.ts'))return code.replace(/'\.\/previews\/[^']+\.webp'/g,"'/models/local/studio-replay.webp'")
    if(id.endsWith('/src/runtime.ts'))return code.replace('const pass = depthPass(renderer)',
      'const pass = {...depthPass(renderer), render(){}, async prepare(){}, async warm(){}}')
      .replace('machine.projectLabware(scene, renderer)','void 0')
  }
}]})
await server.listen()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome',args:['--enable-unsafe-swiftshader']})
try {
  const page=await browser.newPage({viewport:{width:640,height:400},reducedMotion:'reduce'})
  page.on('pageerror',console.error)
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(-400))})
  page.setDefaultTimeout(180000)
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('[data-mode=replay]').click()
  await page.locator('[data-id=universal]').click()
  await page.locator('.start-replay').click()
  await page.locator('#session').waitFor()
  const frame=page.frames()[1]
  await frame.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length||!document.querySelector('#retry').hidden)
  if(await frame.locator('#retry').isVisible())throw Error(await frame.locator('#status').innerText())
  await frame.evaluate(()=>{
    const {director,playback}=flexDebug
    playback.jump(playback.query.durationMs*.36)
    director.choose('deck')
  })
  await frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  console.log('Scene ready')
  for(const opaque of [false,true])for(const style of ['original','white','studio','flat']){
    const image=await frame.evaluate(async look=>{
      const {renderer,scene,camera,machine}=flexDebug
      const {replayStyle}=await import('/src/flex/visual/replayStyle.ts')
      const pass=replayStyle()
      const lens=camera.clone()
      lens.clearViewOffset()
      lens.zoom=1
      lens.aspect=1.6
      lens.updateProjectionMatrix()
      renderer.setRenderTarget(null)
      renderer.shadowMap.enabled=false
      renderer.setDrawingBufferSize(576,360,1)
      renderer.setViewport(0,0,576,360)
      renderer.clear()
      pass.render(machine.root,look,()=>renderer.render(scene,lens))
      const result=renderer.domElement.toDataURL('image/webp',.91)
      pass.dispose()
      return result
    },{style,opaque})
    if(!image.startsWith('data:image/webp;base64,'))throw Error('Expected WebP')
    const path='src/app/previews/'+style+(opaque?'-opaque':'')+'.webp'
    writeFileSync(path,Buffer.from(image.split(',')[1],'base64'))
    console.log(path)
  }
} finally {await browser.close();await server.close()}
