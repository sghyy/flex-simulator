import assert from 'node:assert/strict'
import { networkOnly } from './support/network-only.mjs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({server:{host:'127.0.0.1',port:0,watch:null,hmr:false,open:false}})
const browser = await chromium.launch({channel: process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  await server.listen()
  const p = await browser.newPage({viewport:{width:1180,height:720},locale:'zh-CN',reducedMotion:'no-preference'})
  const errors = []
  p.on('pageerror',e=>errors.push(e.message))
  await networkOnly(p)
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
  const wait = fn => p.waitForFunction(fn,null,{timeout:120000})
  await wait(()=>document.querySelector('#load').hidden)
  const bookmark = () => p.evaluate(()=>{
    const { camera:c,view:v,menu:m,entry } = flexDebug
    return {room:m.environment,p:c.position.toArray(),q:c.quaternion.toArray(),
      zoom:c.zoom,eye:v.eyeHeight,fov:c.fov,blocked:!!m.switching||entry.active}
  })
  const near = (a,b) => {
    for (const key of ['p','q']) assert.ok(a[key].every((v,i)=>Math.abs(v-b[key][i])<1e-6),key)
    for (const key of ['room','zoom','eye','fov']) assert.equal(a[key],b[key],key)
    assert.equal(b.blocked,false)
  }
  const start = async () => {
    await p.keyboard.press('e')
    await wait(()=>flexDebug.entry.active)
  }
  const settle = () => wait(()=>!flexDebug.entry.active && !flexDebug.menu.switching)
  const showroom = await bookmark()
  const lighting = await p.evaluate(()=>{
    const {entry,view,renderer,scene}=flexDebug
    const read=()=>[renderer.toneMappingExposure,scene.getObjectByName('Flex cabin lighting').children[0].intensity]
    const result=[read()]
    entry.start('show',false)
    for(let i=0;i<=5;i++){
      entry.apply(100+i*80,view.controls.target,true)
      result.push(read())
      entry.restore()
    }
    entry.finish()
    return [...result,read()]
  })
  assert.ok(lighting[1][0] < lighting[0][0] && lighting[1][1] === 0)
  assert.ok(lighting[6][1] > 0 && lighting[6][0] === lighting[1][0])
  assert.deepEqual(lighting.at(-1),lighting[0])
  assert.equal(showroom.room,'show')
  // Test the shot clock independently of actual GPU speed. A cold first
  // paint must not consume the entire hand gesture. Replays stay on time.
  const lag = await p.evaluate(async () => {
    const { entry, view, camera } = flexDebug
    const pose = () => [...camera.position.toArray(),...camera.quaternion.toArray()]
    const initial = pose()
    const normal = entry.start('lab',false)
    let peak = 0
    const t = performance.now()
    for(const offset of [0,1800,...Array.from({length:20},(_,n)=>1890+n*90)]) {
      peak = Math.max(peak,entry.apply(t+offset,view.controls.target,true))
      entry.restore()
    }
    entry.finish()
    await normal
    const short = entry.start('lab',true)
    entry.apply(performance.now()+410,view.controls.target,true)
    const expired = !entry.active
    entry.finish()
    await short
    return {peak,expired,initial,final:pose()}
  })
  assert.ok(lag.peak>.98 && lag.expired)
  assert.deepEqual(lag.initial,lag.final)
  await start()
  const landing = await bookmark()
  await p.keyboard.press('w')
  await p.keyboard.press('e')
  await p.mouse.click(48,35)
  await settle()
  const lab = await bookmark()
  assert.equal(lab.room,'lab')
  near(landing,lab)
  await start()
  await p.keyboard.press('Escape')
  await settle()
  near(showroom,await bookmark())
  await start()
  await p.evaluate(()=>window.dispatchEvent(new Event('blur')))
  await settle()
  near(lab,await bookmark())
  await start()
  await p.setViewportSize({width:720,height:1180})
  await settle()
  assert.equal((await bookmark()).blocked,false)
  await p.emulateMedia({reducedMotion:'reduce'})
  await p.evaluate(()=>flexDebug.actions.environment('lab'))
  assert.equal((await bookmark()).blocked,false)
  assert.deepEqual(errors,[])
  console.log('PASS arrival, suppressed input, exact bookmarks, Escape, blur, rotation, reduced motion')
} finally {
  await browser.close()
  await server.close()
}
