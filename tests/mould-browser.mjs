import {createServer} from 'vite'
import {chromium} from 'playwright-core'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import library from '../src/flex/data/labwareLibrary.json' with { type: 'json' }

// Exercise the real renderer and effect shaders, including roles that are
// absent from the default scene. No hardware or protocol commands.
test('catalogue meshes draw on the Flex without shader errors', async () => {
  const server=await createServer({server:{host:'127.0.0.1',port:0,watch:null,hmr:false,open:false}})
  const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
  try {
    await server.listen()
    const page=await browser.newPage({viewport:{width:1024,height:720},locale:'zh-CN'})
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    page.on('console',m=>{
      if(m.type()==='error'||/WebGL:|耗材遮蔽数据|耗材光照记录/.test(m.text()))errors.push(m.text().slice(0,600))
    })
    const url=server.resolvedUrls.local[0] + '?direct-scene'
    await page.route(/^https?:/,route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort())
    await page.goto(url)
    await page.locator('#load').waitFor({state:'hidden',timeout:140000})
    await page.keyboard.press('3')
    await page.waitForTimeout(1600)
    const names=Object.keys(library.models)
    for (let start=0; start<names.length; start+=8) {
      const group=names.slice(start,start+8)
      const count=await page.evaluate(async ids=>{
        const {machine,renderer,invalidate,scene}=window.flexDebug
        const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
        const pieces=await Promise.all(ids.map(id=>machine.showroomPiece(id,'')))
        try {
          pieces.forEach((item,i)=>{
            item.position.set(.164*(i%3),.07,-.107*Math.floor(i/3))
            scene.add(item)
          })
          invalidate()
          await frame()
          const gl=renderer.getContext()
          if(gl.getError()!==gl.NO_ERROR)throw Error('GL error at '+ids.join(', '))
          return pieces.filter(piece=>{
            let meshes=0
            piece.traverse(o=>{if(o.isMesh&&o.material?.visible&&o.visible)meshes++})
            return meshes>0
          }).length
        } finally {
          for(const item of pieces)item.removeFromParent()
          invalidate()
          await frame()
        }
      },group)
      assert.equal(count,group.length,group.join(', '))
      assert.deepEqual(errors.slice(0,2),[])
    }
    assert.deepEqual(errors,[])
    console.log('Rendered', names.length, 'catalogue entries')
  } finally {
    await browser.close()
    await server.close()
  }
})
