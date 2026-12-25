import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { uiOnly } from './support/ui-only.mjs'

const capture=process.env.FLEX_SCREEN_CAPTURE
const server=await createServer({server:{host:'127.0.0.1',port:4854,watch:null,hmr:false,open:false}})
await server.listen()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try {
  const page=await browser.newPage({viewport:{width:1024,height:680},reducedMotion:'reduce',hasTouch:true})
  page.setDefaultTimeout(120000)
  if(!capture)await uiOnly(page)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('[data-mode=replay]').waitFor()
  if(capture)await page.getByText('简体中文',{exact:true}).click()
  await page.evaluate(async()=>{
    const {launch}=await import('/src/app/session.ts')
    const {showcase}=await import('/tests/fixtures/showcase.ts')
    const {source}=showcase, [load,off,timer,on,stop,move]=source.commands
    timer.params.seconds=60
    timer.params.message='Intermission · 展示间歇'
    move.params.strategy='manualMoveWithPause'
    const next={...timer,id:'next',params:{seconds:20}}
    source.commands=[load,off,timer,next,stop,move,on]
    const file=new File([JSON.stringify(source)],showcase.filename,{type:'application/json'})
    launch('replay',()=>{},undefined,file,undefined,false,{value:{style:'original',tier:'low',opaque:false},personal:true})
  })
  await page.locator('#session').waitFor()
  const f=page.frames()[1]
  await f.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length || document.querySelector('#retry:not([hidden])'))
  assert.equal(await f.locator('#retry').isVisible(),false,await f.locator('#status').innerText())
  const draw=()=>f.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))
  const snap=async name=>{if(capture)await page.screenshot({path:capture+'/'+name+'.png'})}
  async function jump(i,offset=0) {
    await f.evaluate(([i,offset])=>{
      const p=flexDebug.playback
      p.jump(p.current.movie.cues[i].start+offset)
    },[i,offset])
    await draw()
  }
  const status=()=>f.evaluate(()=>{
    const {playback:p,director:d,camera}=flexDebug
    return [p.current.clock.index,p.prompt??null,d.focused,d.mode,p.current.clock.playing,p.controlsVisible,camera.near]
  })
  async function xy(x,y){
    const pos=await f.evaluate(([x,y])=>{
      const {machine,camera,director}=flexDebug
      const point=machine.screenPoint(x,y).project(camera)
      const u=(point.x+1)*innerWidth/2,v=(1-point.y)*innerHeight/2
      return [u,v,director.screenAt(u,v)]
    },[x,y])
    assert.ok(pos[2] && Math.abs(pos[2].x-x)<1 && Math.abs(pos[2].y-y)<1,JSON.stringify(pos))
    return pos.slice(0,2)
  }
  // Leave time for software rendering between pointer events in a capture.
  if(capture)await f.evaluate(()=>flexDebug.playback.speed(.25))
  await f.evaluate(()=>flexDebug.director.choose('top'))
  await jump(1)
  await snap('before')
  await jump(2,15000)
  const skipButton=()=>f.evaluate(()=>{
    const {hud}=flexDebug
    const button=hud.regions().find(r=>['Skip this wait','跳过本次等待'].includes(r.title))
    if(!button || hud.hit(button.x,button.y)?.title!==button.title)throw Error('Timeline skip unavailable')
    return [button.x,button.y]
  })
  assert.deepEqual((await status()).slice(0,6),[2,null,false,'top',false,true])
  assert.ok((await status())[6]>1)
  await snap('timer')
  await page.keyboard.press('Space')
  await draw()
  assert.deepEqual((await status()).slice(0,5),[2,null,false,'top',true])
  await page.mouse.click(...await skipButton())
  await draw()
  assert.deepEqual((await status()).slice(0,5),[3,null,false,'top',true])
  await page.touchscreen.tap(...await skipButton())
  await draw()
  assert.deepEqual((await status()).slice(0,5),[4,'confirm',true,'top',false])
  await snap('pause')
  await page.mouse.click(...await xy(510,494))
  await f.waitForFunction(()=>flexDebug.playback.current.clock.index===5 && flexDebug.director.focused)
  await draw()
  await snap('move')
  await page.touchscreen.tap(...await xy(510,494))
  await f.waitForFunction(()=>!flexDebug.director.focused)
  await draw()
  assert.equal((await status())[3],'top')
  assert.ok((await status())[6]>1)
  console.log('confirmed and restored',await status())
  if(!capture){
    // Restore each section's near plane, and the actual onboard feed.
    for(const mode of ['robot','deck','front','right','left','target','onboard','auto']){
      await jump(1)
      await f.evaluate(mode=>flexDebug.director.choose(mode),mode)
      await draw()
      const pose=()=>f.evaluate(()=>{
        const {camera}=flexDebug
        return [...camera.position.toArray(),...camera.quaternion.toArray(),camera.zoom,camera.near]
      })
      const previous=await pose()
      await jump(2)
      assert.deepEqual((await status()).slice(1,4),[null,false,mode])
      await skipButton()
      if(mode!=='auto' && mode!=='target')assert.deepEqual(await pose(),previous)
      await jump(4)
      await xy(512,490)
      await f.evaluate(()=>flexDebug.director.choose('top'))
      assert.equal((await status())[3],mode)
      await jump(1)
      assert.deepEqual(await pose(),previous)
    }
    await f.evaluate(()=>flexDebug.playback.showControls(false))
    await jump(2)
    assert.equal((await status())[5],false)
    await jump(4)
    assert.equal((await status())[5],true)
    // Use the real timeline while the panel has input focus.
    const track=await f.evaluate(()=>{
      const {hud}=flexDebug
      for(let y=innerHeight-1;y>=0;y--){
        const at=hud.scrubAt(innerWidth/2,y)
        if(at)return [innerWidth/2,y]
      }
      throw Error('Timeline unavailable')
    })
    await page.mouse.move(...track)
    await page.mouse.down()
    await page.mouse.move(0,track[1],{steps:6})
    await page.mouse.up()
    await draw()
    assert.deepEqual((await status()).slice(1,6),[null,false,'auto',false,false])
    await f.evaluate(()=>flexDebug.playback.showControls(true))
    await jump(2)
    await page.mouse.move(...await skipButton())
    await page.mouse.down()
    await jump(3)
    await page.mouse.up()
    assert.equal((await status())[0],3,'expired press must not skip the next wait')
    await f.evaluate(()=>flexDebug.playback.reverse())
    await draw()
    assert.equal((await status())[2],false)
    await f.evaluate(()=>flexDebug.playback.reverse())
    await jump(3,19990)
    await f.evaluate(()=>flexDebug.playback.toggle())
    await f.waitForFunction(()=>flexDebug.playback.current.clock.index===4)
    assert.equal((await status())[1],'confirm')
    for(const [width,height] of [[390,780],[720,360],[1120,740]]){
      await page.setViewportSize({width,height})
      await draw()
      const [x,y]=await xy(512,500)
      assert.ok(x>0 && x<width && y>58 && y<height-110)
    }
    await jump(1)
    await f.evaluate(()=>flexDebug.playback.collapse())
    await jump(2)
    await page.mouse.click(...await skipButton())
    await draw()
    assert.deepEqual((await status()).slice(0,3),[3,null,false])
    await page.keyboard.press('End')
    await draw()
    assert.equal((await status())[2],false)
  }
  assert.deepEqual(errors,[])
  console.log('Replay screen capture/interaction checks passed')
} finally {
  await browser.close()
  await server.close()
}
