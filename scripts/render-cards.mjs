import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { mkdirSync,writeFileSync,existsSync } from 'node:fs'
import { resolve } from 'node:path'
const out=resolve(process.argv[2] || 'public/cards')
mkdirSync(out,{recursive:true})
const server=await createServer({server:{host:'127.0.0.1',port:0,watch:null,hmr:false,open:false}})
let browser
try {
  await server.listen()
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
  const page=await browser.newPage()
  page.on('pageerror',console.error)
  await page.route('**/cards.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><script type="module" src="/@vite/client"></script><link rel="icon" href="data:,"></head></html>'}))
  await page.goto(server.resolvedUrls.local[0]+'cards.html')
  const parts=await page.evaluate(async()=>{
    const {buildMachine,labels}=await import('/src/flex/visual/machine.ts')
    const {createScreen}=await import('/src/flex/display/screen.ts')
    const {makeBenchItems}=await import('/src/world/benchItems.ts')
    const {createShowroomThumbnails}=await import('/src/ui/showroomThumbnails.ts')
    const THREE=await import('/node_modules/three/build/three.module.js')
    const renderer=new THREE.WebGLRenderer({alpha:false,antialias:true})
    renderer.toneMapping=THREE.ACESFilmicToneMapping
    renderer.transmissionResolutionScale=.5
    const machine=buildMachine(()=>{},undefined,createScreen())
    const items=makeBenchItems(machine,renderer)
    window.capture=createShowroomThumbnails(renderer,machine.showroomPiece,items.thumbnail)
    return Object.keys(labels)
  })
  const selection=new Set(process.argv.slice(3))
  for(const key of selection) if(!parts.includes(key)) throw Error('Unknown card: '+key)
  for(const part of parts){
    if(selection.size && !selection.has(part)) continue
    if(process.env.RESUME && existsSync(resolve(out,part+'.webp'))) continue
    try {
      const url=await page.evaluate(async key=>{
        const c=await window.capture(key)
        const rgba=c.getContext('2d').getImageData(0,0,c.width,c.height).data
        let solid=0
        for(let i=3;i<rgba.length;i+=4) if(rgba[i]>8)solid++
        if(solid<25||solid>c.width*c.height*.98)throw Error('Invalid silhouette: '+solid)
        return c.toDataURL('image/webp',.91)
      },part)
      if(!url.startsWith('data:image/webp;base64,'))throw Error('WebP not supported')
      writeFileSync(resolve(out,part+'.webp'),Buffer.from(url.split(',')[1],'base64'))
      console.log(part)
    }catch(e){console.error('FAILED',part,e.message);process.exitCode=1}
  }
}finally{await browser?.close();await server.close()}
