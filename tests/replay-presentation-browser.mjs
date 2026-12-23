import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'
import records from './fixtures/analyses.json' with {type:'json'}

// Same empty display geometry as the standard player test. No Python or server input.
const carry=structuredClone(records.cases.find(c=>c.name==='covered').analysis)
const id=carry.commands[1].result.labwareId
carry.commands.push({id:'demo-carry',status:'succeeded',commandType:'moveLabware',result:{},
  params:{labwareId:id,newLocation:{slotName:'C2'},strategy:'usingGripper'}})
const out=process.env.FLEX_DEMO_CAPTURE
if(out)await mkdir(out,{recursive:true})
const server=await createServer({server:{host:'127.0.0.1',port:0,watch:null,hmr:false,open:false}})
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try{
  await server.listen()
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))})
  await page.goto(server.resolvedUrls.local[0]+'?direct-scene&replayDemo=1')
  await page.locator('#load').waitFor({state:'hidden',timeout:150000})
  const settle=async name=>{
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
    if(out)await page.screenshot({path:join(out,'dev-'+name+'.png')})
  }
  const state=()=>page.evaluate(()=>{
    const {camera,menu,state,view,scene,replayDemo:demo,playback:{presentation:port}}=flexDebug
    return {eye:camera.position.toArray(),target:view.controls.target.toArray(),config:JSON.stringify(state),
      count:scene.children.filter(n=>n.name==='dev-replay-label').length,visible:demo.visible,
      selected:demo.selected,caption:demo.caption,mode:menu.environment,query:!!port.query}
  })
  const start=await state()
  assert.equal(start.mode,'show')
  await page.evaluate(async input=>{
    const p=flexDebug.playback
    await p.open(new File([JSON.stringify(input)],'preview.json'))
    if(!p.query)throw Error(p.error||flexDebug.menu.message)
    window.readings=[]
    window.off=p.presentation.observe(f=>readings.push({reason:f.reason,events:f.events.length,at:f.timeMs}))
  },carry)
  const times=await page.evaluate(()=>{
    const q=flexDebug.playback.presentation.query
    const action=q.getCurrentAction(q.durationMs)
    if(action.issue)throw Error(action.issue)
    const events=q.eventsBetween(action.startMs,q.durationMs)
    const a=events.find(e=>e.kind==='attach'),b=events.find(e=>e.kind==='release')
    if(!a||!b)throw Error(JSON.stringify(events.map(e=>e.kind)))
    return [action.startMs,(a.startMs+b.startMs)/2,q.durationMs]
  })
  const visit=async at=>page.evaluate(({at,id})=>{
    const {playback:p}=flexDebug
    p.jump(at)
    const port=p.presentation
    const point=port.locate(id)
    if(!point||!Object.isFrozen(point))throw Error('not located')
    return {time:port.query.getCurrentState().timeMs,xyz:[point.x,point.y,point.z],subject:port.query.getCurrentAction().subject}
  },{at,id})
  const near=(a,b)=>a.every((x,i)=>Math.abs(x-b[i])<1e-6)
  const targets=[]
  for(const [i,t] of times.entries()){
    const s=await visit(t)
    await settle(i)
    const scene=await state()
    assert.equal(s.time,t)
    assert.equal(s.subject,id)
    assert.equal(scene.selected,id)
    assert.ok(scene.visible&&scene.caption)
    assert.ok(near(scene.target,s.xyz))
    assert.equal(scene.count,1)
    targets.push(s.xyz)
  }
  assert.ok(!near(targets[0],targets[1])&&!near(targets[0],targets[2]))
  assert.ok(near((await visit(times[1])).xyz,targets[1]))
  const configure=async options=>page.evaluate(o=>flexDebug.replayDemo.configure(o),options)
  await configure({label:false})
  const plain=await state()
  assert.equal(plain.visible,false)
  assert.equal(plain.selected,id)
  assert.ok(near(plain.target,targets[1]))
  await configure({label:true,highlight:false,follow:false})
  const labels=await state()
  assert.ok(labels.visible&&near(labels.eye,start.eye))
  assert.equal(labels.selected,undefined)
  assert.deepEqual(await page.evaluate(({id})=>{
    const port=flexDebug.playback.presentation,p=port.locate(id)
    return {time:port.query.getCurrentState().timeMs,xyz:[p.x,p.y,p.z]}
  },{id}),{time:times[1],xyz:targets[1]})
  await configure({follow:true,highlight:true})
  await page.evaluate(()=>flexDebug.replayDemo.enable(false))
  await settle('without')
  const off=await state()
  assert.equal(off.count,0)
  assert.ok(near(off.eye,start.eye))
  await page.evaluate(()=>flexDebug.replayDemo.enable())
  const again=await state()
  assert.ok(again.visible&&near(again.target,targets[1]))
  assert.equal(await page.evaluate(()=>readings.reduce((n,r)=>n+r.events,0)),0)
  await page.evaluate(()=>{
    const p=flexDebug.playback
    p.speed()
    p.toggle()
  })
  await page.waitForFunction(()=>readings.some(f=>f.reason==='tick'&&f.at>readings[0].at))
  await page.evaluate(async()=>{await flexDebug.playback.close();window.off()})
  await settle('restored')
  const end=await state()
  assert.equal(end.count,0)
  assert.equal(end.query,false)
  assert.equal(end.config,start.config)
  assert.ok(near(end.eye,start.eye)&&near(end.target,start.target))
  assert.equal(await page.evaluate(()=>readings.at(-1).reason),'exit')
  assert.deepEqual(errors,[])
  console.log(JSON.stringify({times,targets,restored:true,errors}))
}finally{await browser.close();await server.close()}
