import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { uiOnly } from './support/ui-only.mjs'
import { readFileSync } from 'node:fs'

const outDir = process.env.FLEX_DIST || 'dist'
const html = readFileSync(outDir + '/index.html','utf8')
const base = JSON.parse(html.match(/const \{entry, cover, release\} = (.+)/)[1]).entry.split('assets/')[0]
const server = await preview({base, build:{outDir},preview:{host:'127.0.0.1',port:4810}})
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  const page = await browser.newPage({viewport:{width:960,height:600},reducedMotion:process.env.FLEX_MOTION ? 'no-preference' : 'reduce'})
  page.setDefaultTimeout(120000)
  await uiOnly(page)
  await page.addInitScript(()=>{
    const get = HTMLCanvasElement.prototype.getContext
    window.glContexts = new Set()
    HTMLCanvasElement.prototype.getContext = function(kind,...rest){
      const ctx = get.call(this,kind,...rest)
      if(kind.startsWith('webgl') && ctx) window.glContexts.add(ctx)
      return ctx
    }
  })
  const errors=[], paths=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.on('response',r=>{paths.push(new URL(r.url()).pathname);if(r.status()>=400)errors.push(r.url())})
  await page.goto(server.resolvedUrls.local[0])
  const show = page.locator('[data-mode="show"]')
  await show.waitFor()
  const stamp = await page.evaluate(()=>performance.timeOrigin)
  assert.equal(await page.evaluate(()=>window.glContexts.size),0)
  assert.ok(!paths.some(p=>/\.glb$|\/runtime-/.test(p)))
  for (const [width,height] of [[360,740],[720,360],[960,600]]) {
    await page.setViewportSize({width,height})
    assert.equal(await page.locator('#launch').evaluate(l=>l.scrollWidth<=l.clientWidth+1),true)
  }
  const language = html.match(/<html lang="([^"]+)"/)[1]
  assert.equal(await page.locator('html').getAttribute('lang'),language)
  if (language==='en-US') await page.getByText('简体中文').click()
  assert.match(await show.innerText(),/展厅/)
  await page.getByText('English',{exact:true}).click()
  await page.getByText('Settings',{exact:true}).click()
  const options = page.locator('dialog.options')
  await options.getByText('Graphics',{exact:true}).click()
  const preset = options.locator('select').first()
  assert.equal(await preset.inputValue(),'ultra')
  assert.equal(await preset.locator('option').count(),4)
  const fps=options.locator('[data-key=fps]')
  const modeTab=id=>options.locator('[data-profile='+id+']')
  assert.equal(await fps.inputValue(),'30')
  await modeTab('lab').click()
  assert.equal(await fps.inputValue(),'60')
  assert.equal(await preset.inputValue(),'high')
  assert.equal(await options.locator('[data-key=dof]').count(),0)
  await modeTab('replay').click()
  assert.equal(await preset.inputValue(),'balanced')
  assert.equal(await fps.inputValue(),'30')
  assert.equal(await options.locator('[data-key=reflection]').count(),0)
  await modeTab('show').click()
  await options.locator('summary').click()
  await options.locator('[data-key=msaa]').selectOption('2')
  assert.equal(await preset.inputValue(),'custom')
  await page.keyboard.press('Escape')
  await options.waitFor({state:'detached'})
  await page.getByText('Settings',{exact:true}).click()
  await options.getByText('Graphics',{exact:true}).click()
  assert.equal(await preset.inputValue(),'ultra')
  await fps.selectOption('60')
  await options.getByText('Apply to all modes').click()
  await modeTab('replay').click()
  assert.equal(await preset.inputValue(),'ultra')
  await options.getByText('Reset this mode').click()
  assert.equal(await preset.inputValue(),'balanced')
  assert.equal(await fps.inputValue(),'30')
  await modeTab('lab').click()
  await preset.selectOption('balanced')
  await modeTab('show').click()
  await fps.selectOption('30')
  await options.getByText('Save settings').click()
  await options.waitFor({state:'detached'})
  await page.locator('[data-mode="replay"]').click()
  await page.locator('.protocol-row').filter({hasText:/Universal Lab Demo/}).waitFor()
  await page.getByText(/KAPA · Library Quantification/).waitFor()
  await page.getByText(/Pierce · BCA Protein Assay/).waitFor()
  await page.locator('.catalog nav button').last().click()
  await page.locator('[data-id=pickup]').click()
  await page.locator('[data-style=white]').click()
  await page.locator('[data-style=original]').click()
  await page.locator('.catalog nav button').first().click()
  assert.ok(!paths.some(p=>/\/(universal|pierce|kapa|pickup|reader)-/.test(p)))
  assert.equal(await page.evaluate(()=>window.glContexts.size),0)
  assert.ok(!paths.some(p=>p.endsWith('.glb')))
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({state:'detached'})
  console.log('Launcher and library ready without WebGL or models', paths)
  const cdp = await page.context().newCDPSession(page)
  const loops = Number(process.env.FLEX_LOOPS || 3)
  let firstHeap
  for(let i=0;i<loops;i++){
    const mode=['show','lab','replay'][i%3]
    const start=Date.now();console.log('Entering',mode)
    paths.length=0
    await page.locator('[data-mode="'+mode+'"]').click()
    if(mode==='replay')await page.locator('.start-replay').click()
    await page.locator('#session').waitFor()
    const child=page.frames()[1]
    await child.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length)
    assert.equal(page.frames().length,2)
    const state=await child.evaluate(()=>({contexts:glContexts.size,heap:performance.memory.usedJSHeapSize,
      title:document.title,assets:performance.getEntriesByType('resource').filter(r=>r.name.includes('.glb')).length}))
    console.log(i+1,mode,Date.now()-start,state)
    const marks=await child.evaluate(()=>['cover','load','assembled','prepared','submitted','reveal','interactive']
      .map(name=>performance.getEntriesByName('flex:'+name)[0]?.startTime))
    assert.ok(marks.every((time,i)=>Number.isFinite(time) && (!i || time>=marks[i-1])))
    assert.ok(await child.locator('#load').isHidden())
    console.log('Cover to scene, entrance (ms)', Math.round(marks[5]-marks[0]),Math.round(marks[6]-marks[5]))
    assert.equal(state.contexts,1)
    assert.ok(state.title.endsWith(({show:'Showroom',lab:'Laboratory',replay:'Protocol Replay'})[mode]))
    if(mode!=='replay')assert.ok(!paths.some(p=>p.includes('/replayDirector-')))
    assert.equal(paths.filter(p=>/\/universal-/.test(p)).length,mode==='replay'?1:0)
    assert.ok(!paths.some(p=>/\/(pierce|kapa|pickup|reader)-/.test(p)))
    if (mode==='replay') assert.ok(!paths.some(p=>/\.hdr$|\/showroom-|\/lab-/.test(p)), 'Replay must skip both room environments')
    if(mode==='show')assert.ok(!paths.some(p=>p.includes('/player-')))
    if (mode!=='show') assert.ok(!paths.some(p=>p.includes('/showroom-')))
    await page.keyboard.press('e')
    await page.keyboard.press('g')
    const hudAction = name => child.locator('#actions').getByText(name, {exact:true})
    assert.equal(await hudAction('Settings').count(),0)
    assert.equal(await hudAction('Close settings').count(),0)
    for (const title of ['Onboard camera','Playback quality']) {
      assert.equal(await hudAction(title).count(),mode==='replay'?1:0,title)
    }
    assert.equal(await hudAction('Lab guide').count(),mode==='lab'?1:0)
    assert.equal(paths.some(p=>p.includes('/lab-') && p.endsWith('.js')),mode==='lab')
    assert.equal(await hudAction('Exit replay').count(), mode === 'replay' ? 1 : 0)
    if (mode === 'show') {
      assert.ok(!paths.some(p=>p.includes('/lab-')))
      const handled = await child.locator('#scene').evaluate(canvas => {
        const transfer = new DataTransfer()
        transfer.items.add(new File(['{}'], 'sample.json'))
        return !canvas.dispatchEvent(new DragEvent('drop', {dataTransfer:transfer, cancelable:true}))
      })
      assert.equal(handled, true, 'File drops must not navigate away from the showroom')
    }
    await child.locator('#pause-trigger').click({timeout:8000})
    const pause = child.locator('dialog.flex-ui')
    assert.equal(await pause.getByText('Compare layouts').count(), mode === 'show' ? 1 : 0)
    assert.equal(await pause.getByText('Workbench').count(), mode === 'lab' ? 1 : 0)
    if (i === 0) {
      await pause.getByText('Exit fullscreen',{exact:true}).click()
      await page.waitForFunction(()=>!document.fullscreenElement)
      await pause.getByText('Enter fullscreen',{exact:true}).click()
      await page.waitForFunction(()=>document.fullscreenElement?.id==='session')
      await pause.getByText('Compare layouts').click()
      await hudAction('Close comparison').evaluate(b=>b.click())
      await child.locator('#pause-trigger').click()
      await child.locator('dialog.flex-ui').getByText('Settings',{exact:true}).click()
      const settings = child.locator('dialog.options')
      await settings.getByText('Graphics',{exact:true}).click()
      assert.equal(await settings.locator('[data-key=fps]').inputValue(),'30')
      await settings.getByText('Cancel').click()
      await settings.waitFor({state:'detached'})
      await child.locator('dialog.flex-ui').waitFor({state:'detached'})
      await child.locator('#pause-trigger').click()
    }
    if (mode !== 'show') {
      await pause.getByText('Settings',{exact:true}).click()
      const editor=child.locator('dialog.options')
      await editor.getByText('Graphics',{exact:true}).click()
      assert.equal(await editor.locator('[data-profile][aria-pressed=true]').getAttribute('data-profile'),mode)
      assert.equal(await editor.locator('select').first().inputValue(),'balanced')
      await editor.getByText('Cancel').click()
      await editor.waitFor({state:'detached'})
      await child.locator('dialog.flex-ui').waitFor({state:'detached'})
      await child.locator('#pause-trigger').click()
    }
    if (i === 1) {
      await pause.getByText('Workbench').click()
      await pause.waitFor({state:'detached'})
      await hudAction('Close settings').evaluate(b=>b.click())
      await child.locator('#pause-trigger').click()
    }
    await child.getByText('Resume',{exact:true}).click({timeout:15000})
    await child.locator('dialog.flex-ui').waitFor({state:'detached'})
    if (i === 2) {
      await hudAction('Exit replay').evaluate(b=>b.click())
      await page.locator('.protocol-row').filter({hasText:/Universal Lab Demo/}).waitFor({timeout:30000})
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({state:'detached'})
    } else {
      // Browsers reserve Escape for leaving native fullscreen. Test the
      // keyboard pause shortcut only once the document is windowed again.
      await page.evaluate(async()=>{ if(document.fullscreenElement) await document.exitFullscreen() })
      await page.keyboard.press('Escape')
      await child.getByText('Main menu',{exact:true}).click({timeout:8000})
      await child.getByText('Exit',{exact:true}).click()
    }
    await page.locator('#session').waitFor({state:'detached'})
    assert.equal(await page.locator('dialog[open]').count(),0)
    // Detached frames can still be held by the last input or compositor task.
    // Sample after two menu frames and require the same bound on every exit.
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
    await cdp.send('HeapProfiler.collectGarbage')
    const heap = (await cdp.send('Runtime.getHeapUsage')).usedSize
    firstHeap ??= heap
    console.log('Menu heap after GC',i+1,heap)
    // Allow for compilation and UI caches, but catch retained scene graphs.
    assert.ok(heap - firstHeap < 8 * 1024 * 1024, 'Unexpected heap growth after exit')
    assert.equal(page.frames().length,1)
    assert.equal(await page.evaluate(()=>performance.timeOrigin),stamp)
    assert.equal(await page.evaluate(()=>window.glContexts.size),0)
    assert.deepEqual(errors,[])
  }
}finally{await browser.close();server.httpServer.close()}
