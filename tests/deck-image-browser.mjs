// Use real shader draws on a small synthetic scene, independently of UI lifecycle tests.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const server=await createServer({server:{host:'127.0.0.1',port:4818,watch:null,hmr:false,open:false}})
await server.listen()
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try {
  const page=await browser.newPage()
  const errors=[]
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
  await page.goto(server.resolvedUrls.local[0])
  const results=await page.evaluate(async()=>{
    const {depthPass}=await import('/src/world/depth.ts')
    const T=await import('/node_modules/three/build/three.module.js')
    const r=new T.WebGLRenderer({antialias:true})
    r.setSize(160,120,false)
    r.autoClear=false
    const scene=new T.Scene()
    scene.background=new T.Color(0xd14232)
    const camera=new T.PerspectiveCamera(46,4/3,.01,5)
    const pass=depthPass(r)
    pass.configure({fxaa:false,msaa:0,ao:false,dof:false})
    const gl=r.getContext()
    function render(gains,y=60){
      pass.render(scene,camera,true,0,gains&&{gains,aspect:16/9})
      const data=new Uint8Array(4)
      gl.readPixels(80,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,data)
      return Array.from(data).slice(0,3)
    }
    const results=[]
    for(const hdr of new Set([pass.caps.hdr,false])){
      pass.caps.hdr=hdr
      results.push({hdr,base:render(),neutral:render([1,1,1]),gray:render([1,1,0]),
        dim:render([.5,1,1]),contrast:render([1,.5,1]),edge:render([1,1,1],4),exit:render(),error:gl.getError()})
    }
    pass.dispose()
    r.dispose()
    return results
  })
  console.log(results)
  assert.deepEqual(errors,[])
  for(const {base,neutral,gray,dim,contrast,edge,exit,error} of results){
    assert.equal(error,0)
    assert.deepEqual(exit,base)
    assert.deepEqual(neutral,base)
    assert.ok(base[0]>base[1]+50 && Math.max(...edge)<25)
    assert.ok(gray[0]>30 && Math.max(...gray)-Math.min(...gray)<=1)
    for(let i=0;i<3;i++){
      assert.ok(Math.abs(dim[i]-base[i]/2)<=1)
      assert.ok(Math.abs(contrast[i]-(base[i]/2+63.75))<=1)
    }
  }
} finally {
  await browser.close()
  await server.close()
}
