// Mount every scene using the real model loader and navigation clock.
// This is a browser lifecycle check, not a shader or performance benchmark.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { uiOnly } from './support/ui-only.mjs'
import index from '../src/flex/playback/directory.json' with {type:'json'}

const server=await createServer({server:{host:'127.0.0.1',port:4862,watch:null,hmr:false}})
await server.listen()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try {
  const page=await browser.newPage({viewport:{width:960,height:600},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await uiOnly(page)
  await page.goto(server.resolvedUrls.local[0]+'?direct-scene')
  await page.waitForFunction(()=>performance.getEntriesByName('flex:interactive').length,undefined,{timeout:120000})
  for(const {id,stopStep} of index) {
    const result=await page.evaluate(async id=>{
      const p=flexDebug.playback
      if(!await p.previewEntry(id,'simulate'))return {error:flexDebug.menu.message||p.error||'No session'}
      const duration=p.query.durationMs
      const actual=p.current.id
      p.jump(duration/2)
      p.jump(duration)
      const time=p.current.clock.time
      const stop=p.current.movie.cues.at(-1).issue
      p.jump(0)
      const start=p.current.clock.time
      return {actual,duration,time,start,partial:!!stop,closed:await p.close()}
    },id)
    if(result.error){console.error(id,result.error);errors.push(id+' '+result.error);continue}
    assert.equal(result.actual,id)
    assert.equal(result.time,result.duration)
    assert.equal(result.start,0)
    assert.equal(result.partial,!!stopStep)
    assert.ok(result.closed)
    console.log('Mounted, sought and closed',id)
  }
  assert.deepEqual(errors,[])
} finally {await browser.close();await server.close()}
