// Production shell + bundled interpreter. Only the native file chooser is
// automated. The fixture emits text, without any device or lab operations.
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { uiOnly } from './support/ui-only.mjs'

const {version} = JSON.parse(await readFile('package.json','utf8'))
const windows = process.platform === 'win32'
const target = windows ? 'windows' : 'linux'
const executablePath = process.env.FLEX_DESKTOP_EXE || path.resolve(process.env.FLEX_DESKTOP_DIST || 'app-shell/dist','Flex-Simulator-'+version+'-'+target+'-x64',
  windows ? 'Flex Simulator.exe' : 'flex-simulator')
const home = await mkdtemp(path.join(tmpdir(),'flex desktop 测试 '))
const source = path.join(home,'文字 display.py')
const data = path.join(home,'字段 labels.csv')
const invalidDefinition = path.join(home,'invalid.json')
const fixture = await readFile('tests/desktop/display.py','utf8')
const errors = []
let app, page
async function start() {
  app = await _electron.launch({executablePath, args:['--user-data-dir='+path.join(home,'profile'),'--enable-unsafe-swiftshader']})
  page = await app.firstWindow()
  page.setDefaultTimeout(20000)
  page.on('pageerror', e=>{ console.error(e.message); errors.push(e.message) })
  page.on('console', m=>{ if (m.type()==='error') console.error(m.text().slice(0,240)) })
  page.on('request', r=>{ if (/^https?:/.test(r.url())) errors.push(r.url()) })
  await uiOnly(page)
  assert.equal(await page.evaluate(()=>typeof window.flexDesktop?.analyze),'function')
  assert.equal(await page.evaluate(()=>typeof window.require),'undefined')
  assert.equal(await page.evaluate(()=>typeof window.flexDesktop?.checkUpdates),'function')
  const current=await page.evaluate(()=>window.flexDesktop.version)
  assert.equal(current.split('-preview.')[0],version)
  await page.getByText('About',{exact:true}).click()
  await page.getByText('Check for updates',{exact:true}).waitFor()
  await page.getByText('Back',{exact:true}).click()
  await app.evaluate(({dialog}, [python, csv, invalid])=>{
    dialog.showOpenDialog = async (_win, options) => ({
      canceled:false, filePaths:[{py:python,csv,json:invalid}[options.filters[0].extensions[0]]],
    })
  },[source,data,invalidDefinition])
  await page.locator('[data-mode=replay]').click()
}
const click = text => page.getByText(text,{exact:true}).click()
const field = label => page.locator('.run-options').getByLabel(label,{exact:true})
const status = () => page.locator('.run-options .result')
async function analyze(label) {
  await click(label)
  await page.locator('.run-options[aria-busy=false]').waitFor({timeout:60000})
  const result = await status().textContent()
  assert.doesNotMatch(result,/Error|failed/i)
  console.log(result)
  return result
}
try {
  await writeFile(invalidDefinition,'{"result":"ok"}')
  await writeFile(source,fixture)
  await writeFile(data,'title\nhello\n')
  await start()
  await page.getByText('Import analysis JSON').waitFor()
  assert.equal(await page.locator('.desktop-download').count(),0)
  await click('Import Python protocol')
  await click('Choose .py file')
  await page.locator('.definition-picker > summary').click()
  await click('Add labware JSON')
  await page.locator('.definition-picker .error').filter({hasText:'invalid.json'}).waitFor()
  assert.equal(await page.locator('.definition-row').count(),0)
  assert.match(await analyze('Analyze protocol'),/required/)
  await field('Labels').click()
  await page.getByText('字段 labels.csv').waitFor()
  await field('Page').fill('99')
  await click('Analyze again')
  assert.equal(await field('Page').evaluate(e=>e.validity.rangeOverflow),true)
  await field('Page').fill('4')
  await field('Subtitle').check()
  await field('Theme').selectOption('0')
  await field('Zoom').fill('2.5')
  await page.locator('.run-options input[type=text]').fill('First')
  assert.match(await analyze('Analyze again'),/complete/)
  await click('Save only')
  await page.getByText('Offline display test · First',{exact:false}).first().waitFor()
  const output = path.join(home,'analysis.json')
  await app.evaluate(({session}, target)=>{
    globalThis.savedAnalysis = new Promise(resolve=>{
      session.defaultSession.once('will-download', (_event,item)=>{
        item.setSavePath(target)
        item.once('done', (_e,state)=>resolve([state,item.getFilename()]))
      })
    })
  },output)
  await click('Export analysis JSON')
  const [state,filename] = await app.evaluate(()=>globalThis.savedAnalysis)
  assert.equal(state,'completed')
  assert.match(filename, /-analysis\.json$/)
  const exported = await readFile(output,'utf8')
  const stored = await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{
      const req=indexedDB.open('flex-simulator-playback')
      req.onsuccess=()=>resolve(req.result)
    })
    const files=await new Promise(resolve=>{
      const req=db.transaction('files').objectStore('files').getAll()
      req.onsuccess=()=>resolve(req.result)
    })
    db.close()
    return files[0]
  })
  assert.equal(exported,stored)
  assert.equal(JSON.parse(exported).commands.find(c=>c.commandType==='comment').params.message,'Page 4 / light / 2.5 / True')
  await app.close()
  await start()
  await click('Edit parameters')
  await click('Choose .py file')
  assert.equal(await field('Page').inputValue(),'4')
  await click('Reset defaults')
  assert.equal(await field('Page').inputValue(),'2')
  await field('Labels').click()
  await page.getByText('字段 labels.csv').waitFor()
  await page.locator('.run-options input[type=text]').fill('Second')
  assert.match(await analyze('Analyze protocol'),/complete/)
  await click('Save and replay')
  await page.locator('#session').waitFor()
  const frame = page.frames()[1]
  await frame.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length ||
    document.querySelector('#retry:not([hidden])'),undefined,{timeout:150000})
  assert.equal(await frame.locator('#retry').isVisible(),false,await frame.locator('#status').innerText())
  assert.equal(await frame.evaluate(()=>typeof window.flexDesktop),'undefined')
  await page.waitForFunction(()=>document.fullscreenElement?.id==='session')
  await page.keyboard.press('F11')
  await page.waitForFunction(()=>!document.fullscreenElement)
  await page.keyboard.press('F11')
  await page.waitForFunction(()=>document.fullscreenElement?.id==='session')
  console.log('Desktop scene fullscreen and F11 round trip verified')
  await page.reload()
  await page.locator('[data-mode=replay]').click()
  await page.getByText('Edit parameters').first().waitFor()
  assert.equal(await page.locator('.protocol-row').filter({hasText:'Offline display test'}).count(),2)
  await writeFile(source,'invalid syntax!\n')
  await page.getByText('Edit parameters').first().click()
  await click('Choose .py file')
  await page.locator('.run-options .error').waitFor()
  assert.match(await status().textContent(),/File changed/)
  await click('Cancel')
  await click('Import Python protocol')
  await click('Choose .py file')
  await click('Analyze protocol')
  await page.locator('.run-options .error').waitFor()
  await click('Cancel')
  assert.equal(await page.locator('.protocol-row').filter({hasText:'Offline display test'}).count(),2)
  assert.deepEqual(errors,[])
  console.log('Desktop offline import, CSV, scalar overrides, storage, restart, reset, replay and failed import verified')
} catch (e) {
  console.error((await page?.locator('body').innerText().catch(()=>'') ?? '').slice(-550))
  throw e
} finally {
  await app?.close()
  await rm(home,{recursive:true,force:true,maxRetries:3})
}
