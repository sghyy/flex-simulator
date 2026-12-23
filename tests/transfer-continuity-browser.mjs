// Run against saved JSON only. Reuse the application's Three.js scene and
// player in both directions, without waiting for real-time animation or UI.
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'
import registration from '../data/visual/registration.json' with {type:'json'}
import {savedCases,inspectTransfers} from '../scripts/audit-transfers.mjs'
import {makeRecording} from '../src/flex/playback/timeline.ts'

function inspectScene({lid}){
  const {machine,playback}=window.flexDebug
  const {installed,root}=machine, preview=playback.current
  const {layout,motion,modules,cues}=preview.movie
  const bySlot=slot=>installed.get(layout.assembly[slot]?.id)
  const moduleNode=id=>bySlot(layout.modules.get(id))
  const nodes=new Map([...layout.wares].map(([id,w])=>[id,installed.get(w.instance)]))
  const result={frames:0,backwards:0,meshSamples:0,held:0,shuttled:0,manual:0,reader:0,hidden:0,caughtMeshFaults:0}
  const xyz=p=>[p.x*1000,-p.z*1000,p.y*1000]
  const diff=(a,b)=>a.map((v,i)=>v-b[i])
  const near=(a,b)=>Math.hypot(...diff(a,b))<.005
  const world=node=>xyz(root.worldToLocal(node.getWorldPosition(root.position.clone())))
  const active=node=>{
    for(let p=node;p;p=p.parent){
      if(!p.visible)return false
      if(p===root)return true
    }
    return false
  }
  // Pick one real solid per instance, excluding nested, liquid and batch
  // meshes. Empty stack anchors intentionally have no body of their own.
  const groups=new Set(nodes.values()),solids=new Map(),rests=new Map()
  function solid(node){
    if(node.isMesh&&!node.isInstancedMesh&&!node.userData.replayLiquid)return node
    for(const child of node.children)if(!groups.has(child)){
      const mesh=solid(child)
      if(mesh)return mesh
    }
  }
  for(const [id,node] of nodes){
    if(!node||groups.size!==nodes.size)throw Error('Missing or duplicate node '+id)
    const mesh=solid(node)
    if(!mesh&&!layout.wares.get(id).anchorOnly)throw Error('Missing mesh '+id)
    if(mesh)solids.set(id,mesh)
  }
  const points=new Set([0]),reverse=new Set([0])
  for(const c of cues){
    if(c.issue)break
    const t=c.command.commandType
    if(!/^(loadLabware|reloadLabware|loadLid|moveLabware|(?:unsafe\/)?flexStacker\/|absorbanceReader\/)/.test(t))continue
    for(const at of [c.start,c.end,...c.segments.map(s=>s.start),...c.events.map(e=>e.at)])
      for(const ms of [at-.001,at,at+.001])if(ms>=0&&ms<=preview.movie.duration)reverse.add(ms)
    for(const s of c.segments)reverse.add((s.start+s.end)/2)
    for(let ms=c.start;ms<c.end;ms+=1000/30)points.add(ms)
  }
  for(const t of reverse)points.add(t)
  const snapshots=new Map(),previous=new Map()
  function verify(ms,backward){
    preview.apply(ms)
    result.frames++
    if(backward)result.backwards++
    root.updateMatrixWorld(true)
    const f=motion.sample(ms),state=modules.sample(ms).modules,h=f.handoff
    const snapshot=[]
    for(const [id,node] of nodes){
      const p=f.objects.get(id)
      const verify=(ok,message)=>{if(!ok)throw Error(id+' at '+ms+' '+message)}
      verify(node===installed.get(layout.wares.get(id).instance),'replaced instance')
      const parent=p?.held?bySlot('extension'):p?.parentId?(nodes.get(p.parentId)??moduleNode(p.parentId)):undefined
      if(parent)verify(node.parent===parent,'wrong owner')
      const branch=new Set([id])
      let base=p
      while(base?.parentId&&f.objects.has(base.parentId)){
        branch.add(base.parentId)
        base=f.objects.get(base.parentId)
      }
      const handoff=h&&branch.has(h.id)?h:null
      const visible=!!p&&!p.offDeck&&handoff?.opacity!==0
      verify(active(node)===visible,'visibility')
      snapshot.push(node.parent.id,+visible)
      if(!visible){result.hidden++;previous.delete(id);continue}
      const target=[...p.position],point=world(node)
      if(handoff){target[2]+=handoff.lift;result.manual++}
      const part=state.get(base.parentId)
      if(part?.carrier && nodes.get([...branch].at(-1))===installed.get(part.carrier)){
        const anchor=name=>world(moduleNode(base.parentId).getObjectByName(name))
        const home=anchor('SHUTTLE_HOME_DATUM_ANCHOR')
        const contact=anchor('HOPPER_CONTACT_DATUM_ANCHOR')
        const seat=anchor('LABWARE_PLACEMENT_ORIGIN_ANCHOR')
        const delta=diff(part.shuttle<40/97&&seat[2]<contact[2]?contact:seat,home)
        delta.forEach((d,i)=>target[i]+=d)
        result.shuttled++
      }
      verify(near(point,target)||(part?.rpm&&Math.hypot(...diff(point,target))<3),
        'projection '+point+' expected '+target)
      if(p.held)result.held++
      const mesh=solids.get(id)
      if(mesh){
        verify(active(mesh),'hidden solid')
        const localOffset=()=>diff(world(mesh),point)
        const relative=localOffset()
        const opacity=[mesh.material].flat()[0].opacity
        const fade=handoff?.opacity??1
        if(!rests.has(id))rests.set(id,{relative,opacity:opacity/fade})
        const rest=rests.get(id)
        const attached=()=>verify(near(localOffset(),rest.relative),'mesh detached')
        if(p.held&&!result.caughtMeshFaults){
          // A shifted child cannot be detected by inspecting its parent's
          // placement. Briefly displace this actual mesh, never the recording.
          const saved=mesh.position.clone()
          try{
            mesh.position.x+=.012
            mesh.updateMatrix()
            attached()
          }catch(e){
            if(!e.message.endsWith('mesh detached'))throw e
            result.caughtMeshFaults++
          }finally{
            mesh.position.copy(saved)
            mesh.updateMatrix()
          }
          verify(result.caughtMeshFaults===1,'missed injected mesh fault')
        }
        attached()
        verify(Math.abs(opacity-rest.opacity*fade)<.001,'incorrect fade')
        result.meshSamples++
        snapshot.push(Math.round(opacity*1e6))
      }
      const prev=previous.get(id)
      if(!backward&&prev&&ms-prev.ms<35)
        verify(Math.hypot(...diff(point,prev.point))<.65*(ms-prev.ms)+.03,'visible jump from '+prev.ms)
      previous.set(id,{point,ms})
      snapshot.push(...point.map(x=>Math.round(x*1e4)))
    }
    for(const [id,expected] of f.readers){
      const lidNode=moduleNode(id).getObjectByName(lid)
      if(!active(lidNode)||!near(xyz(lidNode.position),expected))throw Error('Reader lid projection '+ms)
      result.reader++
    }
    if(reverse.has(ms)){
      if(backward && snapshots.get(ms)!==snapshot.join())throw Error('Seek mismatch at '+ms)
      snapshots.set(ms,snapshot.join())
    }
  }
  for(const t of [...points].sort((a,b)=>a-b))verify(t,false)
  for(const t of [...reverse].sort((a,b)=>b-a))verify(t,true)
  return result
}

const {values:{manifest,out}}=parseArgs({options:{manifest:{type:'string'},out:{type:'string'}}})
const server=await createServer({server:{host:'127.0.0.1',port:0,watch:null,hmr:false,open:false}})
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
const cases=[],failures=[],skipped=[],totals={}
try{
  await server.listen()
  const url=server.resolvedUrls.local[0] + '?direct-scene'
  const page=await browser.newPage({viewport:{width:1280,height:800},locale:'zh-CN'})
  page.on('pageerror',e=>failures.push({error:e.message}))
  await page.route(/^https?:/,route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort())
  await page.goto(url)
  await page.locator('#load').waitFor({state:'hidden',timeout:150000})
  for(const {spec,file,source} of savedCases(manifest)){
    try{
      const data=inspectTransfers(makeRecording(source))
      if(!data.initial&&!data.arrivals&&!data.reader){skipped.push(spec.name);continue}
      await page.locator('#analysis-file').setInputFiles(file)
      await page.waitForFunction(()=>!flexDebug.playback.loading,null,{timeout:90000})
      const stats=await page.evaluate(inspectScene,registration.reader)
      if(stats.backwards<=1)throw Error('Missing reverse samples')
      if(data.automatic&&(!stats.held||!stats.caughtMeshFaults))throw Error('Missing physical grip samples')
      cases.push({name:spec.name,sha256:spec.sha256,...stats})
      console.log(spec.name,stats.frames)
    }catch(e){console.log(spec.name,e.message.slice(0,210));failures.push({name:spec.name,error:e.message})}
    finally{await page.evaluate(()=>flexDebug.playback.close())}
  }
}finally{
  await browser.close()
  await server.close()
}
for(const c of cases)for(const [key,n] of Object.entries(c))if(typeof n==='number')totals[key]=(totals[key]??0)+n
console.log(cases.length,totals,failures.length)
if(out){
  mkdirSync(out,{recursive:true})
  writeFileSync(resolve(out,'transfers-browser.json'),JSON.stringify({cases,failures,totals,skipped},null,2)+'\n')
}
if(failures.length||!cases.length)process.exitCode=1
