// Check actual GLB loading, finish assignment, AO and replay overrides.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { uiOnly } from './support/ui-only.mjs'

const server = await createServer({server:{host:'127.0.0.1',port:4856,watch:null,hmr:false,open:false}})
await server.listen()
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  const page = await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'})
  page.setDefaultTimeout(120000)
  await uiOnly(page)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{ if (r.status()>=400) errors.push(r.url()) })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('[data-mode=show]').click()
  await page.locator('#session').waitFor()
  const frame=page.frames()[1]
  await frame.locator('[data-configure]').waitFor()
  const result=await frame.evaluate(async()=>{
    const {machine}=flexDebug
    const {createLayoutView}=await import('/src/flex/playback/layoutView.ts')
    const {replayStyle}=await import('/src/flex/visual/replayStyle.ts')
    const {change}=await import('/src/flex/runtime/assembly.ts')
    const finish=m=>[m.color.getHexString(),m.roughness,m.metalness,m.clearcoat??0,!!m.map,
      !!m.normalMap,!!m.roughnessMap,!!m.metalnessMap,m.normalScale?.x]
    const meshes=(root,match)=>{
      const out=[]
      root.traverse(o=>{if(o.isMesh && match(o))out.push(o)})
      return out
    }
    const silver=o=>o.material.name==='MAT_FLEX_PAINT_SILVER'
    const standard=meshes(machine.root.getObjectByName('STANDARD_CHASSIS_MESH'),silver)[0]
    const shell=meshes(machine.root.getObjectByName('FLEX_BODY_MESH'),silver)[0]
    const black=meshes(machine.root.getObjectByName('FLEX_BODY_MESH'),o=>o.material.name==='MAT_FLEX_PAINT_BLACK')[0]
    const frames=[]
    for(const key of ['chute','chuteStaging','stackerChute']){
      const group=await machine.showroomPiece(key,'D3')
      for(const node of ['LOWER_CUTOUT_CHASSIS_MESH','LEFT_CHUTE_GUIDE_WALL_MESH','RIGHT_CHUTE_GUIDE_WALL_MESH',...(key==='chuteStaging'?['RAISED_RIGHT_STAGING_CHASSIS_MESH']:[])]){
        const o=group.getObjectByName(node)
        frames.push({key,paint:finish(o.material),ao:!!o.material.aoMap,uv:o.material.normalMap?.channel})
      }
      if(key==='chuteStaging' && group.getObjectByName('STAGING_CENTER_INSERT_MESH').material.name!=='MAT_FLEX_DECK_R06')
        throw Error('Lost brushed insert')
    }
    let state={}
    for(const [slot,part] of [['D3','stackerChuteCovered'],['C1','shaker'],['C1+','opentrons_96_pcr_adapter'],['C2','adapter']])
      state=change(state,{kind:'set',slot,part})
    const show=await machine.prepareAssembly(state,true)
    show()
    const body=root=>meshes(root,o=>o.material.name==='Flex mould / silver'||silver(o))[0]
    const fixture=()=>['LOWER_CUTOUT_CHASSIS_MESH','LEFT_FRONT_RADIUS_MESH','SLOTTED_COVER_TOP_MESH',
      'CONTINUOUS_INCLINED_BAFFLE_MESH','OUTLET_SIDE_TAB_MESH'].map(n=>machine.installed.get(state.D3.id).getObjectByName(n))
    const original=[...fixture().map(o=>o.material),...['C1+','C2'].map(s=>body(machine.installed.get(state[s].id)).material)]
    const replay=await machine.prepareAssembly({D3:state.D3})
    replay()
    const wares=new Map(['C1+','C2'].map(id=>[id,{id,part:state[id].part,instance:'replay-'+id,position:[0,0,0]}]))
    const layout=await createLayoutView(machine,{wares,initial:new Set()})
    const objects=[...fixture(),...Array.from(wares.values(),w=>body(machine.installed.get(w.instance)))]
    const look=replayStyle()
    const styles={}
    for(const style of ['original','flat','studio','white']){
      look.render(machine.root,{style,opaque:true},()=>{
        styles[style]=objects.map(o=>o.material.color.getHexString())
      })
      if(objects.some((o,i)=>o.material!==original[i]))throw Error('Material changed after replay '+style)
    }
    look.dispose()
    layout.dispose()
    return {standard:finish(standard.material),frames,paints:[shell,black].map(o=>finish(o.material)),chute:original.slice(1,5).map(finish),adapters:original.slice(5).map(finish),styles}
  })
  console.log(JSON.stringify(result))
  assert.equal(result.frames.length,10)
  for(const frame of result.frames)assert.deepEqual(frame.paint,result.standard,frame.key)
  assert.deepEqual(result.frames.map(f=>f.uv),[1,0,0,1,0,0,0,1,0,0])
  assert.ok(result.frames.every(f=>f.ao))
  assert.deepEqual(result.chute,[result.paints[0],...Array(3).fill(result.paints[1])])
  for(const adapter of result.adapters)assert.deepEqual(adapter.slice(0,4),['c0bfbd',.435,.70,0])
  assert.deepEqual(result.styles.original,['b6bcbe','bec1c3','222529','222529','222529','c0bfbd','c0bfbd'])
  assert.deepEqual(result.styles.flat,result.styles.original)
  assert.deepEqual(result.styles.studio,Array(7).fill('98a4b2'))
  assert.deepEqual(result.styles.white,Array(7).fill('ffffff'))
  assert.deepEqual(errors,[])
} finally {await browser.close();await server.close()}
