import { networkOnly } from './support/network-only.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

// Cold start in a new context. Exercise the actual machine loader without
// conflating optional model availability with the initial interactive frame.
const server = await createServer({server:{host:'127.0.0.1',port:0,open:false,hmr:false,watch:null}})
let browser
try {
  await server.listen()
  browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
  const page = await browser.newPage({viewport:{width:960,height:640}, reducedMotion:'reduce'})
  await networkOnly(page)
  const errors = [], requests = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => {
    if (msg.type() === 'error' || /GL_INVALID|INVALID_OPERATION|Program Info Log/.test(msg.text()))
      errors.push(msg.text().slice(0,400))
  })
  page.on('request', r => {
    const path = new URL(r.url()).pathname
    if (path.includes('/models/local/')) requests.push(path.split('/').at(-1))
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('#load').waitFor({state:'hidden',timeout:240000})
  const startup = [...requests]
  const launch = await page.evaluate(() => ({
    parts:Object.values(flexDebug.state).map(x => x.part),
    interactive:performance.getEntriesByName('flex:interactive')[0].startTime,
  }))
  assert.deepEqual(launch.parts,['trash'])
  assert.deepEqual(startup.filter(k=>k.endsWith('.glb')).sort(),[
    'carriage','col1','col2','col3','cover','device','gantry','leftLift','mod-trash','rightLift',
  ].map(k=>k+'.glb').sort())
  assert.ok(!startup.some(k=>k.startsWith('lab') || k.startsWith('mould-')))
  console.log({startup,launch})
  const stats = await page.evaluate(async () => {
    const { machine, renderer } = flexDebug
    const current = () => JSON.stringify([flexDebug.state,machine.root.children.map(g=>g.uuid)])
    const before = current()
    const [a,b] = await Promise.all([machine.instrumentPreview('single50'),machine.instrumentPreview('single50')])
    await machine.instrumentPreview('single50')
    return {stable:before===current(),independent:a!==b,gl:renderer.getContext().getError()}
  })
  assert.deepEqual(stats,{stable:true,independent:true,gl:0})
  for (const key of ['single50.glb','ejector1.glb']) assert.equal(requests.filter(k=>k===key).length,1)
  assert.deepEqual(errors,[])
  console.log('PASS startup exclusions, demand deduplication and unchanged assembly')
} finally {
  await browser?.close()
  await server.close()
}
