import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenPosition, screenTap } from './screen-touch.mjs'

const out = process.env.FLEX_ROOM_CAPTURE
if (out) await mkdir(out, {recursive:true})
const server = await createServer({server:{host:'127.0.0.1',port:0,hmr:false,watch:null,open:false}})
let browser
try {
  await server.listen()
  browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
  const p = await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:900}})
  const errors = [], log = []
  p.on('pageerror', e => errors.push(e.message))
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await p.locator('#load').waitFor({state:'hidden',timeout:150000})
  await p.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  const read = (fn,arg) => p.evaluate(fn,arg)
  const until = fn => p.waitForFunction(fn,undefined,{timeout:40000})
  const settle = async () => {
    await until(() => !flexDebug.menu.switching && !flexDebug.view.transitioning)
    await read(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  const click = async title => {
    const items = await read(() => flexDebug.hud.regions())
    const target = items.find(i => i.title === title)
    assert.ok(target,title + ' missing ' + items.map(i=>i.title).join('/'))
    await p.mouse.click(target.x,target.y)
  }
  const inspect = () => read(() => {
    const {machine:m,menu,playback:a,renderer,studio} = flexDebug
    const c = a.current?.clock
    return {room:menu.environment,active:studio.active,visible:a.controlsVisible,
      machine:m.root.uuid,installed:[...m.installed].map(([id,obj])=>[id,obj.uuid]).sort(),
      stored:menu.state,stock:menu.stock,t:c?.time,step:c?.index,rate:c?.speed,playing:c?.playing,
      status:a.onboard.run()?.status,memory:{...renderer.info.memory}}
  })
  const shot = async name => {
    await settle()
    const state = await inspect()
    log.push({name,...state})
    if (out) await p.screenshot({path:join(out,name+'.jpg'),quality:94})
    return state
  }
  const saved = await inspect()
  await click('协议库')
  await click('Flex · Universal Lab Demo')
  await click('临时预览')
  await until(() => flexDebug.playback.current && !flexDebug.playback.loading)
  await click('隐藏播放控制')
  const show = await shot('01-show')
  assert.equal(show.visible,false)
  await click('配置')
  assert.equal(await read(()=>flexDebug.menu.selected),null)
  await read(() => {
    const d = flexDebug
    d.playback.current.clock.setSpeed(0.25)
    window.shared = {screen:d.machine.screen,preview:d.playback.current,root:d.machine.root,
      canvas:d.machine.screen.canvas, bench:d.bench.prepare}
  })
  const identity = async room => {
    const state=await inspect()
    assert.equal(state.active,room)
    assert.equal(state.room,room)
    assert.equal(await read(() => shared.screen === flexDebug.machine.screen &&
      shared.canvas === flexDebug.machine.screen.canvas && shared.root === flexDebug.machine.root &&
      shared.preview === flexDebug.playback.current),true)
    for (const key of ['installed','stored','stock','machine']) assert.deepEqual(state[key],show[key],key)
    return state
  }
  assert.equal(await read(()=>flexDebug.guide.reach().readable),false)
  const approach = await screenPosition(p,624,276)
  assert.ok(approach)
  await p.mouse.click(approach.x,approach.y)
  await settle()
  assert.equal((await inspect()).playing,false,'approach must not double as a press')
  assert.equal(await read(()=>flexDebug.guide.reach().readable),true)
  await screenTap(p,624,276)
  await until(()=>flexDebug.playback.current.clock.time>0)
  await screenTap(p,624,276)
  const paused = await shot('02-paused')
  assert.ok(!paused.playing && paused.t>0 && paused.status==='paused')
  await screenTap(p,512,536)
  const pixels = async tag => {
    const {png, key, count} = await read(() => {
      const screen=flexDebug.machine.screen
      const ctx=screen.canvas.getContext('2d')
      const data=ctx.getImageData(0,0,1024,600).data
      shared.data ??= data
      let count=0
      for(let i=0;i<data.length;i+=4) if(Math.abs(data[i]-shared.data[i])>8) count++
      return {png:screen.canvas.toDataURL(),key:JSON.parse(screen.pressKey).at(-1),count}
    })
    if(out) await writeFile(join(out,tag+'.png'),Buffer.from(png.split(',')[1],'base64'))
    console.log(tag,key,count)
    // Repeated canvas readback can switch the Chromium raster backend.
    // Require the exact run, status and page, and allow 0.15% edge noise.
    assert.ok(count < 1024*600*0.0015)
    return key
  }
  await settle()
  const sequence = await pixels('before')
  assert.equal(sequence[3],1)
  await click('实验室')
  await settle()
  assert.equal((await identity('lab')).t,paused.t)
  assert.deepEqual(await pixels('after'),sequence,'sequence page must survive the room switch')
  await shot('03-lab')
  await click('展厅')
  await settle()
  assert.equal((await identity('show')).t,paused.t)
  assert.deepEqual(await pixels('back'),sequence)
  await screenTap(p,464,536)
  await click('显示播放控制')
  await click('退出回放')
  await until(()=>!flexDebug.playback.active)
  assert.deepEqual((await inspect()).stored,saved.stored)

  // Force a slow scene transition spanning an acknowledgement boundary.
  const commands = [{commandType:'waitForDuration',params:{seconds:30}},
    {commandType:'waitForResume',params:{message:'Confirm'}},
    {commandType:'comment',params:{message:'End'}}].map(c=>({...c,status:'succeeded',result:{}}))
  await p.locator('#analysis-file').setInputFiles({name:'clock.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({commands}))})
  await until(()=>flexDebug.playback.current && !flexDebug.playback.loading)
  await click('切换倍速')
  await click('隐藏播放控制')
  await read(() => {
    const d=flexDebug
    window.timerPreview=d.playback.current
    d.bench.prepare=async (data,room)=>{
      if(data.state !== timerPreview.movie.layout.assembly)throw Error('wrong room projection')
      await new Promise(resolve=>window.releaseRoom=resolve)
      return shared.bench(data,room)
    }
    d.playback.seek(0.9)
    d.playback.toggle()
  })
  await click('实验室')
  await until(()=>flexDebug.menu.switching && !!window.releaseRoom)
  assert.equal((await inspect()).active,'show')
  assert.equal(await read(()=>flexDebug.playback.close()),false)
  await p.keyboard.press('h')
  await until(()=>flexDebug.playback.onboard.run()?.status==='waiting')
  const wait=await inspect()
  assert.deepEqual([wait.t,wait.active,wait.visible,wait.rate],[30000,'show',false,2])
  await read(()=>{flexDebug.bench.prepare=shared.bench;releaseRoom()})
  await settle()
  const lab=await shot('04-lab-confirm')
  assert.deepEqual([lab.room,lab.status,lab.rate,lab.t],['lab','waiting',2,30000])
  await read(()=>{flexDebug.bench.prepare=async()=>{throw Error('Injected transition failure')}})
  await click('展厅')
  await settle()
  assert.equal((await inspect()).active,'lab')
  assert.equal(await read(()=>flexDebug.menu.message.includes('环境加载失败')),true)
  await read(()=>{flexDebug.bench.prepare=shared.bench})
  for(let i=0;i<20;i++){
    await p.keyboard.press('e')
    await settle()
    const s=await inspect()
    const expected=i%2===0?'show':'lab'
    assert.deepEqual([s.room,s.active,s.t,s.status,s.rate],[expected,expected,30000,'waiting',2])
    assert.equal(await read(()=>flexDebug.playback.current===timerPreview),true)
    if(i===1||i===19)log.push({name:'switch-'+(i+1),...s})
  }
  await click('显示播放控制')
  await click('退出回放')
  await until(()=>!flexDebug.playback.active)
  const final=await inspect()
  assert.equal(final.room,'lab')
  assert.equal(final.machine,saved.machine)
  assert.deepEqual(final.stored,saved.stored)
  assert.deepEqual(errors,[])
  if(out)await writeFile(join(out,'rooms.json'),JSON.stringify(log,null,2))
  console.log('Shared glass, orbit approach, pause, sequence, room delay, failure, 20 switches and restore passed')
}finally{
  await browser?.close()
  await server.close()
}
