import assert from 'node:assert/strict'
import {mkdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'
import records from './fixtures/analyses.json' with {type:'json'}

// Only presentation annotations are appended. The source is a completed,
// offline display fixture, never a protocol or a runtime connection.
const film=structuredClone(records.cases.find(item=>item.name==='lid').analysis)
film.metadata={protocolName:'Flex · 时间轴预览'}
for(let i=0;i<512;i++) film.commands.push({
  id:'title-'+i,commandType:'comment',status:'succeeded',params:{message:'Frame '+(i+1)},result:{},
})
const out=process.env.FLEX_TIMELINE_CAPTURE
if(out)mkdirSync(out,{recursive:true})
const server=await createServer({server:{host:'127.0.0.1',port:0,watch:null,hmr:false,open:false}})
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try {
  await server.listen()
  const url=server.resolvedUrls.local[0]
  const errors=[]
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN',hasTouch:true})
  page.on('pageerror',e=>errors.push(e.message))
  await page.route(/^https?:/,r=>new URL(r.request().url()).origin===new URL(url).origin?r.continue():r.abort())
  await page.goto(url)
  await page.locator('#load').waitFor({state:'hidden',timeout:150000})
  const stable=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
  const shot=async name=>{await stable();if(out)await page.screenshot({path:resolve(out,name+'.png')})}
  const open=async()=>{
    await page.locator('#analysis-file').setInputFiles({
      name:'Timeline.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(film)),
    })
    await page.waitForFunction(()=>!flexDebug.playback.loading && !!flexDebug.playback.current)
  }
  const done=async()=>{
    await page.keyboard.press('Escape')
    await page.waitForFunction(()=>!flexDebug.playback.active)
    assert.equal(await page.locator('#replay-find').count(),0)
  }
  const regions=()=>page.evaluate(()=>flexDebug.hud.regions())
  const locate=async title=>{
    const all=await regions()
    const hit=all.find(b=>b.title.startsWith(title))
    assert.ok(hit,'Missing '+title+' in '+all.map(b=>b.title).join(','))
    return hit
  }
  const click=async title=>{const b=await locate(title);await page.mouse.click(b.x,b.y)}
  const tap=async title=>{const b=await locate(title);await page.touchscreen.tap(b.x,b.y)}
  const inspect=()=>page.evaluate(()=>{
    const {clock,browser:b}=flexDebug.playback.current
    return {index:clock.index,ms:clock.time,playing:clock.playing,group:b.group?.entries.length,
      rows:b.rows.length,first:b.first,open:b.open,query:b.query,segments:b.index.segments.length}
  })
  const base=await page.evaluate(()=>flexDebug.device.revision)
  await open()
  await shot('timeline')
  await click('回放报告')
  await locate('关闭报告')
  const [download]=await Promise.all([page.waitForEvent('download'),click('导出回放报告')])
  assert.equal(download.suggestedFilename(),'Flex-Replay-Report.json')
  const exported=JSON.parse(readFileSync(await download.path(),'utf8'))
  assert.equal(exported.format,'flex-replay-report/1')
  assert.equal(exported.playable,film.commands.length)
  assert.equal(exported.unvisited,0)
  assert.equal(exported.commands,undefined)
  assert.equal((await inspect()).ms,0)
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(()=>!!flexDebug.playback.report),false)
  await page.keyboard.press('i')
  await click('查看仅事件记录')
  assert.equal((await inspect()).query,'mode:marker')
  await click('关闭索引')
  await click('展开事件组')
  const group=await inspect()
  assert.ok(group.group>1 && group.group===group.rows)
  assert.equal(group.ms,0)
  await shot('group')
  await click('命令')
  assert.equal((await inspect()).rows,film.commands.length)
  assert.ok((await regions()).filter(b=>b.title.startsWith('跳至')).length<=10)
  const list=await locate('跳至')
  await page.mouse.move(list.x,list.y)
  await page.mouse.wheel(0,270)
  await page.waitForFunction(()=>flexDebug.playback.current.browser.first>0)
  await click('搜索回放')
  await page.keyboard.type('#212')
  assert.equal((await inspect()).rows,1)
  await shot('search')
  await page.keyboard.press('Enter')
  const jumped=await inspect()
  assert.equal(jumped.index,211)
  assert.ok(!jumped.playing&&!jumped.open)
  assert.equal(jumped.ms,await page.evaluate(()=>flexDebug.playback.current.movie.cues[211].start))
  await page.mouse.move(680,819)
  assert.ok(await page.evaluate(()=>flexDebug.playback.tooltip>0))
  assert.equal((await inspect()).ms,jumped.ms)
  await shot('hover')
  await page.mouse.move(40,500)
  assert.equal(await page.evaluate(()=>flexDebug.playback.tooltip),undefined)
  assert.ok(jumped.segments>0)
  await click('回放索引')
  await click('动作片段')
  await click('搜索回放')
  await page.keyboard.type('#4')
  await click('跳至 #4 ')
  const clipStart=await page.evaluate(()=>flexDebug.playback.current.browser.rows[0].at)
  assert.equal((await inspect()).ms,clipStart)
  await shot('segments')
  await click('关闭索引')
  await page.keyboard.press('Shift+ArrowRight')
  assert.ok((await inspect()).ms>clipStart)
  await page.keyboard.press('Shift+ArrowLeft')
  assert.equal((await inspect()).ms,clipStart)
  await page.setViewportSize({width:390,height:844})
  await stable()
  await tap('回放报告')
  await tap('关闭报告')
  await tap('回放索引')
  await shot('portrait')
  const item=await locate('跳至')
  const before=await inspect()
  const finger=await page.context().newCDPSession(page)
  const touch=(type,x,y)=>finger.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]})
  await touch('touchStart',item.x,item.y+135)
  await touch('touchMove',item.x,item.y+24)
  await touch('touchEnd')
  const after=await inspect()
  assert.ok(after.first>before.first && after.ms===before.ms)
  await tap('跳至')
  assert.equal((await inspect()).open,false)
  await touch('touchStart',180,763)
  await page.waitForFunction(()=>flexDebug.playback.tooltip>0)
  await shot('press')
  await touch('touchEnd')
  await finger.detach()
  assert.equal(await page.evaluate(()=>flexDebug.playback.tooltip),undefined)
  await page.setViewportSize({width:844,height:390})
  await stable()
  await tap('回放报告')
  await tap('关闭报告')
  await tap('展开事件组')
  await shot('landscape')
  await tap('跳至')
  assert.equal((await inspect()).open,false)
  await done()
  await page.evaluate(()=>flexDebug.preferences.setGeneral({language:'en-US'}))
  await open()
  await tap('Replay report')
  await tap('Close report')
  await tap('Timeline')
  await tap('Search replay')
  await page.keyboard.type('title-511')
  assert.equal((await inspect()).rows,1)
  await shot('english')
  await page.keyboard.press('Enter')
  assert.equal((await inspect()).index,film.commands.length-1)
  await done()
  assert.equal(await page.evaluate(()=>flexDebug.device.revision),base)
  assert.deepEqual(errors,[])
  console.log('Timeline browser passed', {steps:film.commands.length,segments:jumped.segments})
} finally {
  await browser.close()
  await server.close()
}
