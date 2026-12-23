import { uiOnly } from './support/ui-only.mjs'
import { networkOnly } from './support/network-only.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { workerSource } from '../scripts/service-worker/build.mjs'

// Count bytes at the server: Resource Timing omits fetches made by the
// worker itself. Require revalidation even of fingerprinted files so disk
// HTTP caching cannot masquerade as a Cache Storage hit.
const dir = process.env.FLEX_DIST || 'dist'
const read = path => readFileSync(join(dir,path))
const chunks = readdirSync(join(dir,'assets')).filter(p=>p.endsWith('.js')).map(p=>'assets/'+p)
const hash = data => createHash('sha256').update(data).digest('hex').slice(0,20)
const html = read('index.html').toString()
const boot = JSON.parse(html.match(/const \{entry, cover, release\} = (.+)/)[1])
const base = boot.entry.slice(0,boot.entry.lastIndexOf('assets/'))
const entry = boot.entry.slice(base.length)
const files = JSON.parse(read('asset-map.json'))
const original = files['models/local/mod-trash.glb']
const removed = files['cards/single50.webp']
let assets = new Set(Object.values(files).flat().concat(chunks))
let overrides = new Map()
let visitedChunks = []
const types = {'.html':'text/html', '.js':'text/javascript', '.glb':'model/gltf-binary',
  '.webp':'image/webp', '.png':'image/png'}
const requests = []
const server = createServer((req,res) => {
  const path = req.url.split('?')[0].slice(base.length) || 'index.html'
  if (!req.url.startsWith(base) || !(assets.has(path) || ['index.html','sw.js'].includes(path))) {
    res.writeHead(404).end()
    return
  }
  const data = overrides.get(path) ?? read(path)
  const tag = '"' + hash(data) + '"'
  res.setHeader('Cache-Control','no-cache')
  res.setHeader('ETag',tag)
  if (req.headers['if-none-match'] === tag) {
    requests.push({path,bytes:0,status:304})
    res.writeHead(304).end()
    return
  }
  const gzip = !/\.(webp|png)$/.test(path) && req.headers['accept-encoding']?.includes('gzip')
  const body = gzip ? gzipSync(data) : data
  if (gzip) res.setHeader('Content-Encoding','gzip')
  requests.push({path,bytes:body.length,status:200})
  res.writeHead(200,{'Content-Type':types[extname(path)] ?? 'application/octet-stream',
    'Content-Length':body.length}).end(body)
})

// Simulate the next release without modifying dist. Padding a glTF JSON
// chunk is a valid, reproducible byte change without altering its geometry.
function upgrade() {
  const old = read(original)
  const end = 20 + old.readUInt32LE(12)
  const model = Buffer.concat([old.subarray(0,end),Buffer.from('    '),old.subarray(end)])
  model.writeUInt32LE(model.length,8)
  model.writeUInt32LE(end - 20 + 4,12)
  const nextModel = original.replace(/\.[a-f0-9]{20}\./,'.'+hash(model)+'.')
  // Each chunk references the entry or another chunk. Simulate Vite's
  // graph hashes, replacing all references, including relative imports.
  const renamed = new Map(chunks.map(name=>[name,name.replace(/-[\w-]+\.js$/, '-'+hash(name+nextModel)+'.js')]))
  for (const key of [original,...chunks,removed]) assets.delete(key)
  assets.add(nextModel)
  const scripts = new Map()
  let replaced = false
  for (const [name,next] of renamed) {
    let js = read(name).toString().replaceAll(original,nextModel)
    if(js.includes(nextModel))replaced = true
    for(const [source,target] of renamed) js=js.replaceAll(source.slice(7),target.slice(7))
    assets.add(next)
    scripts.set(next,Buffer.from(js))
  }
  assert.ok(replaced)
  const {release,script} = workerSource([...assets])
  const updated = html.replace(entry,renamed.get(entry)).replace(boot.release,release)
  overrides = new Map([['index.html',Buffer.from(updated)],['sw.js',Buffer.from(script)],
    [nextModel,model],...scripts])
  return [...visitedChunks.map(path=>renamed.get(path)),nextModel].sort()
}

mkdirSync('test-results',{recursive:true})
const profile = mkdtempSync(join('test-results','delivery-'))
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
const url = 'http://127.0.0.1:' + server.address().port + base
const cacheName = 'flex-static-v1:' + url
const other = 'flex-static-v1:' + url + 'another-project/'
async function visit(label, expected) {
  requests.length = 0
  const browser = await chromium.launchPersistentContext(profile, {
    channel:process.env.CHROME_CHANNEL ?? 'chrome', viewport:{width:720,height:480}, reducedMotion:'reduce',
  })
  try {
    const page = browser.pages()[0] ?? await browser.newPage()
    if (process.env.FLEX_UI_ONLY) await uiOnly(page)
    else await networkOnly(page)
    // Keep optional idle traffic separate from the navigation budget.
    await page.addInitScript(() => Object.defineProperty(navigator,'connection',{value:{saveData:true}}))
    const errors = []
    page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
    page.on('console', msg => { if (msg.type()==='error') console.error(msg.text().slice(0,350)) })
    page.on('response', r => { if (r.status() >= 400) errors.push(r.url()) })
    page.setDefaultTimeout(30000)
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000})
    await page.locator('[data-mode=show]').waitFor()
    const covers = await page.locator('#launch img').evaluateAll(async images=>{
      await Promise.all(images.map(img=>img.decode()))
      return images.map(img=>new URL(img.currentSrc).pathname)
    })
    assert.equal(new Set(covers).size,3)
    assert.ok(covers.every(path=>/\.[a-f0-9]{20}\.webp$/.test(path)))
    const menuBytes = requests.reduce((sum,r)=>sum+r.bytes,0)
    assert.ok(menuBytes < 2_000_000)
    assert.ok(!requests.some(r=>/studio-(show|lab|replay)-[23]/.test(r.path)))
    assert.ok(!requests.some(r=>r.path.endsWith('.glb')))
    console.log('Menu bytes',menuBytes)
    await page.locator('[data-mode=show]').click()
    await page.locator('#session').waitFor()
    const scene = page.frames()[1]
    // A worker update can replace the iframe document between two paints.
    // Poll the performance mark independently of the renderer's idle frames.
    await scene.waitForFunction(() => performance.getEntriesByName('flex:interactive').length ||
      document.querySelector('#retry:not([hidden])'),undefined,{timeout:240000,polling:100})
    assert.equal(await scene.locator('#retry').isVisible(),false,await scene.locator('#status').innerText())
    assert.deepEqual(errors,[])
    const release = (overrides.get('index.html')?.toString() ?? html).match(/"release":"([a-f0-9]+)"/)[1]
    await page.waitForFunction(id => navigator.serviceWorker.controller?.scriptURL.endsWith('?v='+id),release)
    const scenePaths = await scene.evaluate(() => performance.getEntriesByType('resource')
      .filter(r=>r.name.startsWith(location.origin + '/')).map(r=>new URL(r.name).pathname))
    // Two menu covers are never requested by the showroom iframe itself.
    const resources = [...new Set([...scenePaths,...covers])]
    assert.equal(scenePaths.filter(p=>p.endsWith('.glb')).length,10)
    assert.ok(!scenePaths.some(p=>/studio-(show|lab|replay)-[23]/.test(p)), 'Save Data must not fetch additional views')
    assert.equal(resources.filter(p=>p.includes('/occlusion.')).length,4)
    assert.ok(resources.some(p=>p.includes('/mod-trash.')))
    assert.ok(!resources.some(p=>/\/(lab[-.]|mould-|cards\/)/.test(p)))
    const startup = resources.map(p=>p.slice(base.length)).sort()
    await page.waitForFunction(async ({cacheName,paths}) => {
      if (!navigator.serviceWorker.controller) return false
      const keys = await (await caches.open(cacheName)).keys()
      return keys.length === paths.length && keys.every(k=>paths.includes(new URL(k.url).pathname))
    },{cacheName,paths:label === 'restart' ? [...resources,base + removed] : resources})
    const content = requests.filter(r=>!['sw.js','index.html'].includes(r.path))
    const total = requests.reduce((n,r)=>n+r.bytes,0)
    console.log(label, {total, assets:content.reduce((n,r)=>n+r.bytes,0),
      files:content.length, checks:requests.filter(r=>!content.includes(r))})
    assert.deepEqual(content.map(r=>r.path).sort(),expected ?? startup)
    if (label === 'cold') {
      visitedChunks=startup.filter(path=>chunks.includes(path))
      assert.ok(total < 25000000)
      await page.evaluate(async ({removed,other})=>{
        await (await fetch(removed)).arrayBuffer()
        await (await caches.open(other)).put('keep',new Response('keep'))
      },{removed,other})
      await page.waitForFunction(async ({cacheName,removed}) =>
        !!(await (await caches.open(cacheName)).match(removed)),{cacheName,removed})
    } else {
      assert.ok(await page.evaluate(async other => !!(await (await caches.open(other)).match('keep')),other))
      if (!content.length) assert.ok(total < 1000000)
    }
    await page.goto('about:blank')
  } catch (error) {
    console.error('Test failure',label,requests)
    console.error(await browser.pages()[0]?.evaluate(async name => {
      const reg = await navigator.serviceWorker.getRegistration()
      return { active: reg?.active?.scriptURL, waiting: reg?.waiting?.scriptURL,
        stored: (await (await caches.open(name)).keys()).map(k=>new URL(k.url).pathname) }
    },cacheName).catch(()=>null))
    throw error
  } finally {
    await browser.close() // Terminate Chromium, including its worker process.
  }
}
try {
  await visit('cold')
  await visit('restart',[])
  await visit('upgrade',upgrade())
  await visit('restart after upgrade',[])
} finally {
  server.close()
  rmSync(profile,{recursive:true,force:true})
}
