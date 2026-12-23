import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'
import records from './fixtures/analyses.json' with {type:'json'}

const out=process.env.FLEX_REPLAY_CAPTURE
if(out)mkdirSync(out,{recursive:true})
const server=await createServer({server:{host:'127.0.0.1',port:0,watch:null,hmr:false,open:false}})
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const errors=[]
const checks=[]
try{
  await server.listen()
  const url=server.resolvedUrls.local[0] + '?direct-scene'
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN'})
  page.setDefaultTimeout(30000)
  page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error') console.error(m.text().slice(0,160))})
  await page.route(/^https?:/,route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort())
  await page.goto(url)
  await page.locator('#load').waitFor({state:'hidden',timeout:150000})
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  const stable=async()=>await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
  const shot=async name=>{await stable();if(out)await page.screenshot({path:resolve(out,name+'.png')})}
  const btn=async name=>{
    const pos=await page.evaluate(name=>flexDebug.hud.regions().find(r=>r.title===name),name)
    assert.ok(pos,'Missing '+name+' in '+await page.evaluate(()=>flexDebug.hud.regions().map(b=>b.title).join(',')))
    await page.mouse.click(pos.x,pos.y)
  }
  const waitOpen=async()=>{
    await page.waitForFunction(()=>!flexDebug.playback.loading)
    assert.ok(await page.evaluate(()=>!!flexDebug.playback.current),await page.evaluate(()=>flexDebug.menu.message||flexDebug.playback.error))
  }
  const file=(analysis,name='scene')=>({name:name+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(analysis))})
  const ref=n=>records.cases.find(x=>x.name===n).analysis
  const state=()=>page.evaluate(()=>({
    original:flexDebug.device.assembly===flexDebug.state,revision:flexDebug.device.revision,
    busy:flexDebug.menu.busy, blocked:flexDebug.device.blocked, session:flexDebug.device.session,
    undo:flexDebug.menu.canUndo, redo:flexDebug.menu.canRedo, lights:flexDebug.device.railLights,
    pose:flexDebug.device.motion, window:flexDebug.machine.manual.openness,
    modules:flexDebug.device.devices.modules.map(m=>[m.id,m.state]),
    ids:[...flexDebug.machine.installed.keys()].sort(),stored:localStorage.getItem('flex-simulator.10.1.0.layout')
  }))
  const camera=()=>page.evaluate(()=>{
    const {camera,view}=flexDebug
    return [view.index,...camera.position.toArray(),...view.controls.target.toArray(),camera.zoom].map(v=>Math.round(v*1e6))
  })
  const open=async analysis=>{
    const viaCatalog=await page.evaluate(()=>!flexDebug.hud.regions().some(r=>r.title==='导入分析 JSON'))
    if(viaCatalog)await btn('协议库')
    const pending=page.waitForEvent('filechooser')
    await btn('导入分析 JSON')
    await (await pending).setFiles(file(analysis))
    if(viaCatalog){
      await page.waitForFunction(()=>flexDebug.playback.catalog?.id&&!flexDebug.playback.catalog.busy)
      await btn('临时预览')
    }
    await waitOpen()
    assert.equal(await page.evaluate(()=>flexDebug.playback.current.movie.cues.at(-1).issue),undefined)
  }
  const close=async()=>{
    await btn('退出回放')
    await page.waitForFunction(()=>!flexDebug.playback.active)
    await stable()
  }
  const key=async k=>{await page.keyboard.press(k);await stable()}
  const seek=async x=>{await page.evaluate(x=>flexDebug.playback.seek(x),x);await stable()}
  const snapshot=()=>page.evaluate(()=>{
    const d=flexDebug,m=d.machine,c=d.playback.current.clock
    m.root.updateMatrixWorld(true)
    const matrices=[]
    for(const group of m.installed.values())group.traverse(n=>{
      if(n.isMesh)matrices.push(...n.matrixWorld.elements.map(x=>Math.round(x*1e7)))
    })
    for(const k of ['left','right','extension'])matrices.push(...m.anchors.get(k).matrixWorld.elements.map(x=>Math.round(x*1e7)))
    return {time:c.time,duration:c.duration,playing:c.playing,speed:c.speed,index:c.index,matrices}
  })
  const base=await state()
  // Optional local rendering fixture, never distributed or required by the suite.
  const extra=process.env.FLEX_REPLAY_FIXTURE
  if(extra){
    await page.locator('#analysis-file').setInputFiles(resolve(extra))
    await page.waitForFunction(()=>!flexDebug.playback.loading,null,{timeout:150000})
    await waitOpen()
    const audit=await page.evaluate(()=>{
      const p=flexDebug.playback.current
      const {movie}=p
      if(movie.cues.at(-1).issue)return {failure:movie.cues.at(-1).issue}
      const samples=movie.cues.flatMap(c=>[c.start,(c.start+c.end)/2,c.end])
      const matrix=(time)=>{
        p.apply(time)
        flexDebug.machine.root.updateMatrixWorld(true)
        const a=[]
        for(const mesh of flexDebug.machine.installed.values()) {
          a.push(+mesh.visible,...mesh.matrixWorld.elements.map(v=>Math.round(v*1e6)))
        }
        if(!a.every(Number.isFinite))throw Error('Invalid display transform')
        return a.join(',')
      }
      const forward=samples.map(matrix)
      let different=0
      for(let i=samples.length-1;i>=0;i--)if(matrix(samples[i])!==forward[i])different++
      return {steps:movie.cues.length,objects:movie.layout.wares.size,modules:movie.layout.modules.size,
        distinct:new Set(movie.cues.map(c=>c.command.commandType)).size,
        simplified:movie.layout.approximated.length,frames:samples.length*2,different}
    })
    console.log('Extra display-only record',audit)
    if(out)writeFileSync(resolve(out,'mesh-audit.json'),JSON.stringify(audit,null,2))
    assert.equal(audit.failure,undefined)
    assert.equal(audit.different,0)
    await close()
    assert.deepEqual(await state(),base)
    checks.push('external mesh-only rendering fixture, forward and reverse')
  }
  console.log('Loaded',base.ids.length)
  await shot('entry')
  const initialCamera=await camera()
  await open(ref('lid'))
  assert.equal(await page.evaluate(()=>flexDebug.device.session?.kind),'playback')
  await btn('播放控制台')
  await btn('播放机位 · 甲板')
  await page.waitForFunction(()=>!flexDebug.view.transitioning)
  await seek(0)
  const start=await snapshot()
  await shot('closed')
  await seek(.53)
  const middle=await snapshot()
  assert.notDeepEqual(middle.matrices,start.matrices)
  await shot('mid')
  await key('End')
  const end=await snapshot()
  assert.equal(end.time,end.duration)
  assert.notDeepEqual(end.matrices,middle.matrices)
  await shot('open')
  await seek(.53)
  assert.deepEqual(await snapshot(),middle)
  await key('Home')
  await btn('切换倍速')
  assert.equal((await snapshot()).speed,2)
  await btn('播放')
  await page.waitForFunction(()=>flexDebug.playback.current.clock.time>0)
  await key('Space')
  assert.equal((await snapshot()).playing,false)
  await page.mouse.move(375,819)
  await page.mouse.down()
  await page.mouse.move(884,819,{steps:4})
  await page.mouse.up()
  const drag=await snapshot()
  assert.ok(drag.time/drag.duration>.70 && drag.time/drag.duration<.76,'scrub '+drag.time/drag.duration)
  const directorCamera=await camera()
  assert.notDeepEqual(directorCamera,initialCamera)
  await close()
  assert.deepEqual(await state(),base)
  assert.deepEqual(await camera(),initialCamera)
  checks.push('3D lid, reverse seek, keyboard, speed, pointer drag, restore')
  console.log(checks.at(-1))
  for(const name of ['pair','wares','covered','display','stacker','timer','pause','csv']){
    await open(ref(name))
    await seek(1)
    if(name==='wares'||name==='pair')await shot(name)
    if(name==='pause'){
      await seek(0)
      await key('Space')
      await page.waitForFunction(()=>!flexDebug.playback.current.clock.playing)
      assert.equal((await snapshot()).index,1)
    }
    await close()
    assert.deepEqual(await state(),base)
    checks.push(name)
    console.log(name)
  }
  // Synthetic visualization fixture: carry an empty nested display object.
  const carry=structuredClone(ref('covered'))
  const object=carry.commands[1].result.labwareId
  carry.commands.push({id:'display-carry',status:'succeeded',commandType:'moveLabware',result:{},
    params:{labwareId:object,newLocation:{slotName:'C2'},strategy:'usingGripper'}})
  carry.metadata={protocolName:'空件搬运 · 合成画面检查'}
  await open(carry)
  const pose=()=>page.evaluate(id=>{
    const {movie,clock}=flexDebug.playback.current
    const grip=flexDebug.machine.installed.get(movie.layout.assembly.extension.id)
    const item=flexDebug.machine.installed.get(movie.layout.wares.get(id).instance)
    const lid=flexDebug.machine.installed.get([...movie.layout.wares.values()].find(w=>w.parentId===id).instance)
    return {held:item.parent===grip,covered:lid.parent===item,slot:movie.motion.sample(clock.time).objects.get(id).slot}
  },object)
  const before=await pose()
  assert.equal(before.held,false)
  const fraction=await page.evaluate(id=>{
    const {movie}=flexDebug.playback.current
    const candidates=Array.from({length:200},(_,i)=>i/200)
      .filter(f=>movie.motion.sample(movie.duration*f).objects.get(id).held)
    return candidates[Math.floor(candidates.length/2)]
  },object)
  assert.ok(fraction)
  await seek(fraction)
  const held=await snapshot()
  assert.equal((await pose()).held,true)
  assert.equal((await pose()).covered,true)
  await shot('carry')
  await seek(1)
  const after=await pose()
  assert.ok(after.covered&&!after.held&&after.slot!==before.slot)
  await seek(0)
  assert.deepEqual(await pose(),before)
  await seek(fraction)
  assert.deepEqual(await snapshot(),held)
  await close()
  assert.deepEqual(await state(),base)
  checks.push('synthetic empty nested mesh picked, held, released, rewound')
  // Synthetic empty parts cover a late replacement followed by returning the
  // first plate, including the lid which has stayed attached while off deck.
  const replacement=structuredClone(ref('covered'))
  const [,plate,top]=replacement.commands
  const original=plate.result.labwareId, lidId=top.result.labwareId
  const second=structuredClone(plate)
  second.id='later-load'
  second.result.labwareId='later'
  const move=(labwareId,newLocation)=>({
    status:'succeeded',commandType:'moveLabware',result:{},params:{labwareId,newLocation,strategy:'manualMoveWithPause'},
  })
  replacement.metadata={protocolName:'空件更替 · 合成画面检查'}
  replacement.commands.push(move(original,'offDeck'),{commandType:'waitForResume',status:'succeeded',result:{}},
    second,move('later',{slotName:'C2'}),move(original,plate.params.location))
  await open(replacement)
  const inspect=async (step,expected)=>{
    const got=await page.evaluate(({step,original,lidId})=>{
      const {machine,playback}=flexDebug
      const {movie}=playback.current
      const time=step===movie.count?movie.duration:movie.cues[step].start+.001
      playback.seek(time/movie.duration)
      const get=id=>machine.installed.get(movie.layout.wares.get(id).instance)
      const all=[get(original),get(lidId),get('later')]
      return {ids:all.map(x=>x.uuid),visible:all.map(x=>x.visible),
        linked:get(lidId).parent===get(original),detached:get('later').parent===machine.root,
        position:movie.motion.sample(time).objects.get('later')?.slot??null,error:playback.error}
    },{step,original,lidId})
    assert.deepEqual(got.visible,expected)
    assert.equal(got.linked,true)
    assert.equal(got.error,'')
    if(step<5)assert.ok(got.detached&&got.position===null)
    return got
  }
  const firstIds=(await inspect(0,[true,true,false])).ids
  assert.equal(new Set(firstIds).size,3)
  for(const step of [8,4,5,0,8,5,4,0]){
    const got=await inspect(step,step===8?[true,true,true]:step===5?[false,false,true]:
      step===4?[false,false,false]:[true,true,false])
    assert.deepEqual(got.ids,firstIds)
    if(step===5)assert.equal(got.position,plate.params.location.slotName)
    if(step===8)assert.equal(got.position,'C2')
  }
  await close()
  assert.deepEqual(await state(),base)
  checks.push('late same-slot GLB, off-deck return with lid, no cloned or stale instances')
  const unsupported=structuredClone(ref('lid'))
  unsupported.commands.push({status:'succeeded',commandType:'laterExtension',params:{},result:{}})
  await page.evaluate(data=>{
    const dt=new DataTransfer()
    dt.items.add(new File([JSON.stringify(data)],'stopped.json',{type:'application/json'}))
    document.querySelector('canvas').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))
  },unsupported)
  await waitOpen()
  await key('End')
  assert.match(await page.evaluate(()=>flexDebug.playback.current.clock.cue.issue),/laterExtension/)
  await key('ArrowLeft')
  assert.equal(await page.evaluate(()=>flexDebug.playback.current.clock.cue.issue),undefined)
  await key('Escape')
  await page.waitForFunction(()=>!flexDebug.playback.active)
  assert.deepEqual(await state(),base)
  checks.push('drop from desktop, stop on unsupported, step back, Escape')
  const long=structuredClone(ref('lid'))
  long.commands.push({status:'succeeded',commandType:'waitForDuration',params:{seconds:120},result:{}})
  await open(long)
  await key('Space')
  await page.mouse.move(492,819)
  await page.mouse.down()
  assert.equal((await snapshot()).playing,false)
  await page.mouse.move(724,819,{steps:2})
  await page.mouse.up()
  assert.equal((await snapshot()).playing,true)
  await key('Space')
  await close()
  checks.push('scrub suspends active playback and resumes on release')
  await page.locator('#analysis-file').setInputFiles(file(ref('rejected')))
  await page.waitForFunction(()=>!flexDebug.playback.active&&!!flexDebug.menu.message)
  assert.deepEqual(await state(),base)
  checks.push('rejected preserves assembly')
  await page.setViewportSize({width:390,height:844})
  await stable()
  await open(ref('lid'))
  const finger=await page.context().newCDPSession(page)
  await finger.send('Emulation.setTouchEmulationEnabled',{enabled:true})
  const touch=async(type,x,y)=>finger.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]})
  await touch('touchStart',65,763)
  await touch('touchMove',258,763)
  await touch('touchEnd')
  const touched=await snapshot()
  assert.ok(Math.abs(touched.time/touched.duration-.69)<.025,'portrait seek '+touched.time/touched.duration)
  await btn('播放控制台')
  await btn('播放机位 · 整机')
  await page.waitForFunction(()=>!flexDebug.view.transitioning)
  await shot('phone')
  await page.setViewportSize({width:844,height:390})
  await stable()
  await shot('landscape')
  await touch('touchStart',670,326)
  await touch('touchMove',240,326)
  await touch('touchEnd')
  const landscape=await snapshot()
  assert.ok(Math.abs(landscape.time/landscape.duration-.244)<.025,'landscape seek '+landscape.time/landscape.duration)
  await finger.send('Emulation.setTouchEmulationEnabled',{enabled:false})
  await finger.detach()
  await close()
  assert.deepEqual(await state(),base)
  checks.push('phone portrait and landscape, emulated touchscreen seeks')
  await page.setViewportSize({width:1280,height:800})
  await stable()
  // Force a failure *after* the film already installed its replacement
  // meshes. Fail the first restore too and exercise the actual retry UI.
  const history=async action=>{
    const revision=await page.evaluate(action=>{
      const {device,actions}=flexDebug
      const prior=device.revision
      if(action==='edit')actions.preset(Object.keys(device.assembly).length?'empty':'full')
      else actions.history(action)
      return prior
    },action)
    await page.waitForFunction(old=>flexDebug.device.revision>old&&!flexDebug.device.blocked,revision)
  }
  await history('edit')
  const changed=await state()
  await history('undo')
  const saved=await state()
  assert.deepEqual(saved.ids,base.ids)
  assert.ok(saved.redo)
  const failed=await page.evaluate(async analysis=>{
    const {machine,playback,device}=flexDebug
    const prepare=machine.prepareAssembly
    let calls=0
    try{
      machine.prepareAssembly=async layout=>{
        if(++calls===2)return false
        const apply=await prepare(layout)
        return ()=>{apply();throw Error('test: interrupted projection')}
      }
      await playback.open(new File([JSON.stringify(analysis)],'broken.json'))
      return {calls,error:playback.error,owner:device.session?.kind}
    }finally{machine.prepareAssembly=prepare}
  },ref('lid'))
  assert.equal(failed.calls,2)
  assert.equal(failed.owner,'playback')
  assert.match(failed.error,/装配恢复失败|Restore failed/)
  await close()
  assert.deepEqual(await state(),saved)
  await history('redo')
  assert.deepEqual((await state()).ids,changed.ids)
  await history('undo')
  assert.deepEqual((await state()).ids,base.ids)
  checks.push('projection interruption, failed recovery, retry, release and undo/redo')
  await btn('实验室')
  await page.waitForFunction(()=>flexDebug.menu.environment==='lab'&&!flexDebug.menu.switching)
  const labBase=await state()
  await open(ref('pair'))
  await seek(.6)
  assert.equal(await page.evaluate(()=>flexDebug.playback.observation),'director')
  await key('h')
  await shot('lab')
  assert.equal(await page.evaluate(()=>flexDebug.playback.controlsVisible),false)
  const stand=await camera()
  await page.keyboard.down('a')
  await page.waitForTimeout(440)
  await page.keyboard.up('a')
  await page.waitForTimeout(350)
  const walked=await camera()
  assert.notDeepEqual(walked,stand)
  await btn('显示播放控制')
  await seek(.15)
  assert.notDeepEqual(await camera(),walked)
  await btn('隐藏播放控制')
  assert.deepEqual(await camera(),walked)
  await key('h')
  await close()
  assert.deepEqual(await camera(),walked)
  assert.deepEqual(await state(),labBase)
  checks.push('laboratory, restore after switching modes')
  assert.deepEqual(errors,[])
  if(out)writeFileSync(resolve(out,'browser.json'),JSON.stringify({checks,errors},null,2))
  console.log('PASS',checks)
} finally { await browser.close();await server.close() }
