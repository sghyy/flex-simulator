// Exercise the photo UI independently of GPU speed and native share-sheet availability.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'
const server=await createServer({server:{host:'127.0.0.1',port:4833,watch:null,hmr:false,open:false}})
await server.listen()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try {
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('download',()=>errors.push('Unexpected download'))
  await page.goto(server.resolvedUrls.local[0])
  await page.evaluate(async()=>{
    const css=(await import('/src/ui/showroom.css?inline')).default
    document.head.appendChild(document.createElement('style')).textContent=css
    const {showroomPhoto}=await import('/src/ui/showroomPhoto.ts')
    const {change}=await import('/src/flex/runtime/assembly.ts')
    const scene=document.createElement('canvas')
    scene.width=1440
    scene.height=1200
    const ctx=scene.getContext('2d')
    ctx.fillStyle='#1133dd'
    ctx.fillRect(0,0,1440,1200)
    window.openSheet=()=>showroomPhoto(scene,change({},{kind:'preset',name:'full'}),'sheet')
    const revoked=URL.revokeObjectURL.bind(URL)
    window.revoked=[]
    URL.revokeObjectURL=url=>{window.revoked.push(url);revoked(url)}
    Object.defineProperties(navigator,{
      canShare:{value:()=>true,configurable:true},
      share:{value:async({files:[file]})=>{
        window.shared=[file.name,file.type,file.size]
        throw new DOMException('Cancel','AbortError')
      }},
    })
    window.openSheet()
  })
  const img=page.locator('.sr-preview img')
  const dialog=page.locator('.sr-preview')
  const save=page.locator('[data-save-photo]')
  const tabs=page.locator('.sr-preview-modes button')
  await img.waitFor()
  assert.equal(await save.getAttribute('download'),'Flex-configuration.png')
  const first=await img.getAttribute('src')
  const size=await img.evaluate(async image=>{
    const probe=document.createElement('canvas').getContext('2d')
    for(const x of [0,1439]) {
      probe.drawImage(image,x,620,1,1,0,0,1,1)
      if(probe.getImageData(0,0,1,1).data[2]!==221) throw Error('Unexpected edge band')
    }
    return (await (await fetch(image.src)).blob()).size
  })
  await page.locator('[data-share-photo]').tap()
  assert.deepEqual(await page.evaluate(()=>window.shared),['Flex-configuration.png','image/png',size])
  assert.equal(await img.getAttribute('src'),first)
  for(const [width,height] of [[320,568],[390,844],[568,320],[720,360],[1100,800]]) {
    await page.setViewportSize({width,height})
    const box=await save.boundingBox()
    assert.ok(box && box.x+box.width<=width+1 && box.y+box.height<=height+1,JSON.stringify({width,height,box}))
    assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1 && d.scrollHeight<=d.clientHeight+1))
    assert.ok((await img.boundingBox()).height>70)
    assert.ok((await img.boundingBox()).width>=Math.min(600,width-24))
  }
  await page.locator('.sr-preview-tools button').first().click()
  assert.ok(await page.locator('.sr-preview-stage').evaluate(s=>s.scrollHeight<=s.clientHeight+1))
  await page.locator('[data-photo-zoom]').click()
  assert.ok(await page.locator('.sr-preview-stage').evaluate(s=>s.scrollHeight>s.clientHeight))
  await tabs.first().click()
  await img.waitFor()
  assert.deepEqual(await img.evaluate(i=>[i.naturalWidth,i.naturalHeight]),[1440,1200])
  assert.equal(await save.getAttribute('download'),'Flex-showroom.png')
  assert.ok(await page.evaluate(s=>window.revoked.includes(s),first))
  await tabs.evaluateAll(([plain,list])=>{list.click();plain.click();list.click()})
  await img.waitFor()
  assert.equal(await save.getAttribute('download'),'Flex-configuration.png')
  const last=await img.getAttribute('src')
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'detached'})
  assert.ok(await page.evaluate(s=>window.revoked.includes(s),last))
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'canShare',{value:()=>false})
    window.openSheet()
  })
  await img.waitFor()
  assert.ok(!await page.locator('[data-share-photo]').isVisible())
  assert.ok(await save.isVisible())
  await page.locator('[data-close-photo]').click()
  await dialog.waitFor({state:'detached'})
  assert.deepEqual(errors,[])
  console.log('Preview: edges, mobile layout, zoom, file share cancellation, fallback, rapid switching, URL cleanup passed')
} finally {
  await browser.close()
  await server.close()
}
