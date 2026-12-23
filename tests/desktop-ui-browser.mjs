// Exercise the packaged renderer with deterministic main-process responses.
// No external requests, scripts or instruments are involved.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server=await preview({base:'/',build:{outDir:'app-shell/dist/web'},preview:{host:'127.0.0.1',port:4821}})
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try{
  const page=await browser.newPage({viewport:{width:760,height:540},reducedMotion:'reduce'})
  page.setDefaultTimeout(9000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    window.checks=0
    window.releases=0
    const id='sample/fixture/1'
    window.flexDesktop={
      version:'0.33.0-preview.1',
      async checkUpdates(){
        if(!window.checks++ && !localStorage.getItem('flex.desktop.updates.daily'))throw Error('offline')
        return {state:'available',latest:'0.33.0',summary:'New <b>features</b>'}
      },
      async openReleases(){window.releases++},
      async pick(){return {id:'session',name:'Example.py',digest:'stub'}},
      async csv(){return 'labels.csv'},
      async definitions(_job,remove){
        if(remove)return {files:[],issues:[]}
        return {files:[{name:'valid.json',id}],issues:[{name:'bad.json',reason:'invalid'}]}
      },
      async analyze(_job,values,files){
        window.call={values,files}
        if(!files.length)return {result:{result:'parameter-value-required',runTimeParameters:[
          {type:'int',variableName:'count',displayName:'Count',default:2},
          {type:'csv_file',variableName:'labels',displayName:'Labels'},
        ]}}
        if(!window.retriedAnalysis){
          window.retriedAnalysis=true
          return {missing:[id,'sample/second/2'],detail:'example error'}
        }
        return {result:{result:'ok',commands:[],runTimeParameters:[]}}
      },
      async release(){window.released=true},
    }
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.keyboard.press('F11')
  await page.waitForFunction(()=>document.fullscreenElement===document.documentElement)
  await page.keyboard.press('F11')
  await page.waitForFunction(()=>!document.fullscreenElement)
  const click=text=>page.getByText(text,{exact:true}).click()
  await click('About')
  assert.match(await page.locator('dialog[open]').innerText(),/Local analysis up to API Level 2\.31/)
  assert.equal(await page.evaluate(()=>window.checks),0)
  const dialog=page.locator('dialog[open]')
  assert.match(await dialog.innerText(),/preview\.1/)
  await click('Check for updates')
  await page.getByText(/Could not check/).waitFor()
  await click('Check for updates')
  await page.getByText(/0\.33\.0 is available/).waitFor()
  assert.match(await dialog.innerText(),/-x64\.msi/)
  await click('View GitHub release ↗')
  assert.equal(await page.evaluate(()=>window.releases),1)
  await dialog.getByText('New <b>features</b>').waitFor()
  await dialog.getByRole('checkbox').check()
  await click('Back')
  await page.reload()
  await click('Update · v0.33.0')
  await click('Skip this version')
  await page.evaluate(()=>localStorage.removeItem('flex.desktop.updates.last'))
  await page.reload()
  await click('About')
  assert.equal(await page.evaluate(()=>window.checks),1)
  assert.equal(await page.locator('.update-badge').isVisible(),false)
  await click('Check for updates')
  await click('Remind me later')
  await page.reload()
  await page.locator('[data-mode=replay]').waitFor()
  assert.equal(await page.evaluate(()=>window.checks),0)
  await page.locator('[data-mode=replay]').click()
  await click('Import Python protocol')
  await click('Choose .py file')
  const panel=page.locator('.run-options')
  const picker=panel.locator('.definition-picker')
  assert.ok(!await picker.evaluate(d=>d.open))
  await click('Analyze protocol')
  await panel.getByLabel('Count').fill('7')
  await panel.getByLabel('Labels').click()
  await click('Analyze again')
  await picker.getByText(/reported in this analysis · 2/).waitFor()
  assert.ok(!await panel.getByText('Save only').isVisible())
  await click('Add labware JSON')
  assert.match(await picker.innerText(),/bad.json/)
  await click('Remove')
  assert.equal(await picker.locator('.definition-row').count(),0)
  await click('Add labware JSON')
  await click('Analyze again')
  await panel.getByText('Save only').waitFor()
  assert.deepEqual(await page.evaluate(()=>window.call),{values:{count:7},files:['labels']})
  assert.ok(!await picker.evaluate(d=>d.open))
  await picker.locator('summary').first().click()
  await click('Remove')
  assert.ok(!await panel.getByText('Save only').isVisible())
  await click('Cancel')
  await page.waitForFunction(()=>window.released)
  assert.deepEqual(errors,[])
  console.log('Desktop renderer passed manual update, offline/retry, definition recovery, invalidation and cancellation.')
} finally {
  await browser.close()
  await server.close()
}
