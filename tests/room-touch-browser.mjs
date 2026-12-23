import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenPosition } from './screen-touch.mjs'

const server = await createServer({server:{host:'127.0.0.1',port:0,hmr:false,watch:null,open:false}})
let browser
try {
  await server.listen()
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
  const p=await browser.newPage({locale:'zh-CN',hasTouch:true,viewport:{width:390,height:844}})
  const errors=[]
  p.on('pageerror',err=>errors.push(err.message))
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await p.locator('#load').waitFor({state:'hidden',timeout:150000})
  await p.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  const settle=async()=>{
    await p.waitForFunction(()=>!flexDebug.menu.switching && !flexDebug.view.transitioning)
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  }
  const tap=async title=>{
    const buttons=await p.evaluate(()=>flexDebug.hud.regions())
    const b=buttons.find(x=>x.title===title)
    assert.ok(b,title+' absent '+buttons.map(b=>b.title).join(' / '))
    await p.touchscreen.tap(b.x,b.y)
    await settle()
  }
  await tap('协议库')
  await tap('Flex · Universal Lab Demo')
  await tap('临时预览')
  await p.waitForFunction(()=>!!flexDebug.playback.current&&!flexDebug.playback.loading)
  await tap('隐藏播放控制')
  await tap('触摸屏')
  for(const [width,height] of [[390,844],[844,390],[320,568],[667,375],[1024,768],[1280,720]]){
    await p.setViewportSize({width,height})
    await settle()
    const r=await p.evaluate(()=>{
      const {guide,machine:m,camera}=flexDebug
      const {readable,width,height}=guide.reach()
      return {readable,width,height,bottom:(1-m.screenPoint(0,600).project(camera).y)*innerHeight/2}
    })
    const button=await screenPosition(p,512,536)
    console.log(width,height,r,button)
    if(!r.readable||!button){errors.push(width+'x'+height);continue}
    for(const x of [512,464]){
      const at=await screenPosition(p,x,536)
      assert.ok(at)
      await p.touchscreen.tap(at.x,at.y)
      await settle()
      assert.equal(await p.evaluate(()=>JSON.parse(flexDebug.machine.screen.pressKey).at(-1)[3]),x===512?1:0)
    }
    await tap('实验室')
    assert.equal(await p.evaluate(()=>flexDebug.menu.environment),'lab')
    await tap('展厅')
    assert.equal(await p.evaluate(()=>flexDebug.menu.environment),'show')
    assert.equal(await p.evaluate(()=>flexDebug.playback.current.clock.time),0)
  }
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  await server.close()
}
