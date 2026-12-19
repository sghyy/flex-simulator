import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out=process.env.FLEX_EXPERIENCE_CAPTURE
if(out)await mkdir(out,{recursive:true})
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false,watch:null,open:false}})
let browser
try{
  await server.listen()
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
  const log=[],errors=[]
  for(const touch of [false,true]){
    const page=await browser.newPage({locale:'zh-CN',hasTouch:touch,viewport:touch?{width:390,height:844}:{width:1366,height:768}})
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
    await page.goto(server.resolvedUrls.local[0])
    await page.locator('#load').waitFor({state:'hidden',timeout:150000})
    const state=()=>page.evaluate(()=>{
      const {playback:p,director:d,menu}=flexDebug,clock=p.current?.clock
      return {visible:p.controlsVisible,tools:p.toolsOpen,id:p.current?.id,compact:p.compact,
        step:p.onboard.run()?.step,t:clock?.time,duration:clock?.duration,playing:clock?.playing,
        speed:clock?.speed,reverse:clock?.reversed,loop:clock?.loop,zoom:p.magnification,view:d.mode,
        active:d.active,info:d.info,highlight:d.highlight,environment:menu.environment,captured:menu.captured}
    })
    const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
    const click=async name=>{
      const list=await page.evaluate(()=>flexDebug.hud.regions())
      const hit=list.find(i=>i.title===name)
      assert.ok(hit,name+' missing · '+list.map(i=>i.title).join('/'))
      if(touch)await page.touchscreen.tap(hit.x,hit.y)
      else await page.mouse.click(hit.x,hit.y)
      await settle()
    }
    async function shot(name){
      const tag=(touch?'phone-':'desktop-')+name
      log.push({tag,...await state()})
      if(out)await page.screenshot({path:join(out,tag+'.png')})
    }
    const until=fn=>page.waitForFunction(fn,undefined,{timeout:40000})
    const start=async()=>{
      await click('协议库')
      await shot('catalog')
      await click('Flex · Motion Showcase')
      await shot('setup')
      await click('临时预览')
      await until(()=>flexDebug.playback.query&&!flexDebug.playback.loading)
    }
    const tools=()=>click('播放控制台')
    const key=key=>page.keyboard.press(key)
    await start()
    await tools()
    await shot('controls')
    await click('空间信息')
    await click('高亮目标')
    await click('放大时间轴')
    await click('倒放')
    const st=await state()
    assert.ok(st.info&&st.highlight&&st.reverse&&st.zoom===2)
    await click('关闭控制台')
    await click('从末尾倒放')
    await until(()=>flexDebug.playback.current.clock.playing)
    await click('暂停回放')
    const reverse=await state()
    assert.ok(reverse.t>reverse.duration*.4&&reverse.reverse&&!reverse.playing)
    await tools()
    await click('倒放')
    await click('缩小时间轴')
    await click('关闭控制台')
    await page.evaluate(()=>flexDebug.playback.seek(.37))
    await tools()
    await click('设起点 A')
    await page.evaluate(()=>flexDebug.playback.seek(.57))
    await tools()
    await click('设终点 B')
    const ab=await state()
    assert.deepEqual(ab.loop,{start:ab.duration*.37,end:ab.duration*.57})
    await click('播放')
    await until(()=>flexDebug.playback.current.clock.time<flexDebug.playback.current.clock.loop.end)
    await click('暂停回放')
    assert.ok((await state()).t>=ab.loop.start)
    await shot('loop')
    await tools()
    await click('清除循环')
    await click('播放机位 · 目标')
    await page.waitForTimeout(900)
    assert.equal((await state()).view,'target')
    await shot('target')
    if(touch){
      await page.setViewportSize({width:844,height:390})
      await settle()
    }
    await tools()
    await shot('drawer')
    await click('精简模式')
    assert.ok((await state()).compact)
    await shot('mini')
    await click('展开时间轴')
    await tools()
    await click('隐藏播放控制')
    assert.equal((await state()).visible,false)
    await click('显示播放控制')
    await click('退出回放')
    await until(()=>!flexDebug.playback.active)
    assert.equal((await state()).active,false)
    await key('e')
    await until(()=>flexDebug.menu.environment==='lab'&&!flexDebug.menu.switching&&!flexDebug.view.transitioning)
    await start()
    assert.equal((await state()).visible,false)
    await shot('lab')
    if(!touch){
      await key('v')
      await until(()=>flexDebug.menu.captured)
      await key('h')
      await until(()=>!flexDebug.menu.captured && flexDebug.playback.controlsVisible)
      await key('h')
      await until(()=>flexDebug.menu.captured&&!flexDebug.playback.controlsVisible)
      await key('Escape')
      await until(()=>!flexDebug.menu.captured)
      await page.waitForTimeout(250)
    }
    await click('显示播放控制')
    await tools()
    await click('播放机位 · 甲板')
    await until(()=>flexDebug.director.active)
    await click('隐藏播放控制')
    assert.equal((await state()).active,false)
    await shot('operator')
    await click('显示播放控制')
    await click('退出回放')
    await until(()=>!flexDebug.playback.active)
    await page.close()
  }
  if(out)await writeFile(join(out,'experience.json'),JSON.stringify({log,errors},null,2))
  assert.deepEqual(errors,[])
  console.log('PASS',log.length,'states · real HUD, loop, reverse, annotation, camera release, mouse capture, portrait & landscape touch')
}finally{ await browser?.close();await server.close() }
