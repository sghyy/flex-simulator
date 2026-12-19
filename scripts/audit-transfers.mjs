// Inspect display-only JSON snapshots. No protocol execution or physical device dependencies.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {PlaybackClock} from '../src/flex/playback/clock.ts'

const json=raw=>JSON.parse(raw.toString().replace(/^\uFEFF/,''))
const epsilon=0.001 // milliseconds, applied on both sides of boundaries
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const relative=(a,b)=>a.map((v,i)=>v-b[i])
const same=(a,b)=>distance(a,b)<1e-6
const point=({x,y,extension})=>[x,y,extension]
const setup=new Set(['loadLabware','loadModule','loadPipette','loadLid','loadLidStack','loadLiquid',
  'loadLiquidClass','comment','configureNozzleLayout','configureForVolume','flexStacker/setStoredLabware','flexStacker/fill'])
const carrier=r=>r.adapterId??r.adapterLabwareId??r.labwareId??r.primaryLabwareId

export function* savedCases(manifest){
  if(!manifest)throw Error('Expected --manifest <path>')
  const {cases}=json(readFileSync(manifest))
  if(!Array.isArray(cases)||cases.length===0)throw Error('Empty manifest')
  for(const spec of cases){
    const file=resolve(dirname(manifest),spec.file)
    const raw=readFileSync(file)
    if(createHash('sha256').update(raw).digest('hex')!==spec.sha256)throw Error('Changed sample '+spec.name)
    yield {spec,file,source:json(raw)}
  }
}

function descendants(places,id) {
  const found=new Set([id])
  for(const parent of found)
    for(const [child,p] of places)if(p.parentId===parent)found.add(child)
  return found
}
function checkPlacement(node,to,expect){
  const site=to?.slotName??to?.addressableAreaName??to
  if(['offDeck','gripperWasteChute','wasteChuteLocation','systemLocation'].includes(site)||to?.offDeck)
    expect(node.offDeck,'expected retirement')
  else if(to?.labwareId||to?.moduleId)
    expect(node.parentId===(to.labwareId??to.moduleId),'wrong destination parent')
  else if(/^[A-D][1-4]$/.test(site))
    expect(!node.offDeck && node.slot?.replace(/\++$/,'')===site,'wrong deck location')
}

function declared(command) {
  const {commandType:type,params:p,result:r}=command
  if(type==='loadLabware'||type==='loadLid')return [r.labwareId??p.labwareId]
  if(type==='loadLidStack')return [r.stackLabwareId??p.stackLabwareId,...r.labwareIds].filter(Boolean)
  if(type.startsWith('flexStacker/')||type==='unsafe/flexStacker/manualRetrieve'){
    const items=r.storedLabware??r.addedLabware??[r]
    return items.flatMap(x=>[x.adapterLabwareId??x.adapterId,x.primaryLabwareId??x.labwareId,x.lidLabwareId??x.lidId]).filter(Boolean)
  }
  return []
}

function motionTarget(command){
  const {commandType:t,params:p,result:r}=command
  if(t==='moveLabware')return {id:p.labwareId,mode:p.strategy}
  if(t==='unsafe/flexStacker/manualRetrieve')return {id:carrier(r),mode:'manualRetrieve'}
  if(t==='flexStacker/retrieve'||t==='flexStacker/store')return {id:carrier(r),mode:t.slice(12)}
}

// A raw step is only an ordering boundary. Interior samples are uniform in
// elapsed display time and include the exact midpoint of every submovement.
function times(cue,stepMs){
  const result=new Set([cue.start, cue.end-epsilon])
  for(const s of cue.segments)result.add((s.start+s.end)/2)
  for(const at of [...cue.segments.map(x=>x.start),...cue.events.map(x=>x.at)])
    for(const t of [at-epsilon,at,at+epsilon])if(t>=cue.start&&t<cue.end)result.add(t)
  for(let ms=cue.start;ms<cue.end;ms+=stepMs)result.add(ms)
  return Array.from(result).sort((a,b)=>a-b)
}

export function inspectTransfers(movie) {
  const {layout,motion,cues}=movie
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const stats={initial:0,arrivals:0,automatic:0,manual:0,offDeck:0,shuttle:0,stockHandoffs:0,branches:0,
    boundaries:0,poses:0,reader:0,transfers:[]}
  const births=new Map(), seen=new Set(),clock=new PlaybackClock(movie)
  let opening=true
  for(const c of cues){
    if(c.issue)break
    const type=c.command.commandType
    if(!setup.has(type)&&!(type==='home'&&!births.size))opening=false
    for(const id of declared(c.command)){
      if(births.has(id))continue
      if(!layout.wares.has(id))throw Error('Missing declaration '+id)
      births.set(id,opening?0:c.start)
      if(opening)stats.initial++
      else stats.arrivals++
    }
  }
  const initial=motion.sample(0).objects
  for(const [id,t] of births){
    check(initial.has(id)===(t===0),'Opening presence '+id)
    if(t>0)check(!motion.sample(t-epsilon).objects.has(id),'Early arrival '+id)
    check(motion.sample(t).objects.has(id),'Missing arrival '+id)
  }
  const points=new Set([0])
  const permitted=new Map()
  const visibility=new Map()
  function canChange(at,ids){
    if(!visibility.has(at))visibility.set(at,new Set())
    for(const id of ids)visibility.get(at).add(id)
  }
  for(const cue of cues){
    if(cue.issue)break
    const {command,start,end,events,segments}=cue
    const {index,commandType:type,params:p,result:r}=command
    const expect=(ok,text)=>check(ok,'#'+(index+1)+' '+type+' · '+text)
    for(const t of [start,end,...events.map(e=>e.at),...segments.flatMap(s=>[s.start,s.end])])points.add(t)
    if(type==='reloadLabware'){
      const branch=descendants(motion.sample(start).objects,p.labwareId)
      permitted.set(start,branch)
      canChange(start,branch)
    }
    if(type==='loadLabware'||type==='loadLid')checkPlacement(motion.sample(start).objects.get(r.labwareId??p.labwareId),p.location,expect)
    if(type.startsWith('absorbanceReader/')&&events.some(e=>e.kind==='attach')){
      const t=times(cue,1000/60)
      let prev
      for(const ms of t){
        const v=motion.sample(ms).readers.get(p.moduleId)
        if(prev)expect(distance(v,prev.v)<=.41*(ms-prev.ms)+.001,'reader lid jump')
        prev={ms,v}
      }
      stats.reader++
    }
    const target=motionTarget(command)
    if(!target)continue
    const {id,mode}=target
    const inventory=mode==='manualRetrieve'||(mode==='store'&&p.strategy==='manual')
    const source=motion.sample(start),dest=motion.sample(inventory||mode==='store'?end:end-epsilon)
    const from=source.objects.get(id),to=dest.objects.get(id)
    expect(from&&to,'missing transfer ID '+id)
    const group=descendants(source.objects,id)
    stats.branches+=group.size-1
    const automatic=mode==='usingGripper'
    const manual=mode==='manualMoveWithPause'||mode==='manualMoveWithoutPause'
    const shuttle=mode==='retrieve'||mode==='store'||inventory
    expect(automatic||manual||shuttle,'unknown strategy')
    const edge=kind=>events.filter(e=>e.kind===kind)
    const release=edge('release')[0]?.at,grip=edge('attach')[0]?.at
    if(type==='moveLabware')checkPlacement(to,p.newLocation,expect)
    if(manual){
      stats.manual++
      if(from.offDeck||to.offDeck)stats.offDeck++
      const pause=mode==='manualMoveWithPause'
      expect(cue.pause===pause,'manual pause flag')
      if(start>0){
        clock.seek(start-epsilon)
        clock.play()
        clock.tick(0)
        clock.tick(1)
        expect(pause?!clock.playing&&clock.time===start:clock.time>start,'manual pause crossing')
      }
      expect(edge('manual').length===1&&!edge('attach').length&&edge('release').length===1,'manual edge order')
      expect(segments.length===2 && segments[0].kind==='manualLift'&&segments[1].kind==='manualPlace'
        && release===segments[0].end && release===segments[1].start && release===(start+end)/2
        && edge('manual')[0].at===start,'missing manual transition')
      for(const ms of [start,end-epsilon]){
        const h=motion.sample(ms).handoff
        expect(h?.opacity===1&&h.lift<.001,'missing visible endpoint')
      }
      for(const t of [release-epsilon,release,release+epsilon]){
        const h=motion.sample(t).handoff
        expect(h?.id===id && h.opacity===0 && h.lift>0,'visible relocation')
      }
      permitted.set(release,group)
      canChange(release,group)
    }else if(automatic){
      stats.automatic++
      expect(!from.offDeck && edge('attach').length===1 && edge('release').length===1 && grip<release,'automatic edge order')
      const labels=segments.map(s=>s.kind)
      const phases=['descend','grasp','lift','lower','release','withdraw']
      let prev=-1
      for(const phase of phases){
        const i=labels.indexOf(phase,prev+1)
        expect(i>prev,'missing phase '+phase)
        prev=i
      }
      const a=p.pickUpOffset,b=p.dropOffset
      const delta=['x','y','z'].map(k=>(b?.[k]??0)-(a?.[k]??0))
      if(to.offDeck||Math.hypot(...delta)>1e-6)permitted.set(release,group)
      if(to.offDeck)canChange(release,group)
      if(!to.offDeck){
        const old=motion.sample(release-epsilon).objects.get(id).position
        expect(distance(relative(old,to.position),delta)<.001,'unexplained seating jump')
      }
    }else{
      const store=mode==='store'
      canChange(inventory||store?end:start,group)
      expect(to.offDeck===store && to.parentId===p.moduleId,'wrong shuttle destination')
      const mid=movie.modules.sample((start+end)/2).modules.get(p.moduleId)
      if(inventory){
        stats.stockHandoffs++
        expect(!mid?.carrier&&!edge('attach').length,'manual inventory used motor')
      }else{
        stats.shuttle++
        expect(mid?.carrier===layout.wares.get(id).instance,'shuttle lost carrier')
      }
    }
    const path=times(cue,1000/60)
    stats.poses+=path.length
    let heldOffset,last,high=-Infinity
    for(const ms of path){
      const cur=motion.sample(ms)
      const root=cur.objects.get(id)
      expect(root,'missing in-flight object')
      if(automatic){
        const held=grip<=ms&&ms<release
        expect(!!root.held===held,'holder mismatch')
        if(held){
          expect(!root.offDeck,'hidden held branch')
          const offset=relative(root.position,point(cur.pose))
          heldOffset??=offset
          expect(same(offset,heldOffset),'object detached from jaw')
          high=Math.max(high,root.position[2])
        }else{
          const fixed=ms<grip?from:to
          expect(same(root.position,fixed.position)&&root.offDeck===fixed.offDeck,'movement outside grip')
        }
        if(last){
          const bound=(ms-last.ms)*.41+.001
          expect(distance(point(cur.pose),last.jaw)<=bound,'jaw discontinuity at '+ms)
          if(!permitted.has(ms))expect(distance(root.position,last.position)<=bound,'object discontinuity at '+ms)
        }
      }else if(manual){
        const h=cur.handoff
        expect(h?.id===id&&h.opacity>=0&&h.opacity<=1&&h.lift>=0&&h.lift<=18,'invalid handoff at '+ms)
        if(last){
          const sign=ms<=release?1:-1
          expect(sign*(h.lift-last.h.lift)>=-1e-6&&sign*(last.h.opacity-h.opacity)>=-1e-6,'handoff reversed')
        }
        const fixed=ms<release?from:to
        expect(same(root.position,fixed.position)&&root.offDeck===fixed.offDeck&&!root.held,'early or late manual placement')
        expect(same(point(cur.pose),point(source.pose))&&cur.jawWidthMm===source.jawWidthMm,'manual moved jaw')
        if(last)expect(Math.abs(h.lift-last.h.lift)<=.05*(ms-last.ms)+.001 &&
          Math.abs(h.opacity-last.h.opacity)<=.004*(ms-last.ms)+.001,'handoff opacity or height jump')
      }
      for(const child of group){
        if(child===id)continue
        const before=source.objects.get(child),item=cur.objects.get(child)
        expect(item?.parentId===before.parentId&&item?.offDeck===root.offDeck&&
          same(relative(before.position,from.position),relative(item.position,root.position)),'orphaned descendant '+child)
      }
      last={ms,position:root.position,jaw:point(cur.pose),h:cur.handoff}
    }
    if(automatic)expect(high>from.position[2]+.001,'no lift between endpoints')
    stats.transfers.push({step:index+1,mode,id,from:from.offDeck?'offDeck':from.slot,to:to.offDeck?'offDeck':to.slot,
      children:group.size-1,start,end,grip,release})
  }
  for(const at of [...points].sort((a,b)=>a-b)){
    const before=motion.sample(at-epsilon).objects,now=motion.sample(at).objects,after=motion.sample(at+epsilon).objects
    stats.boundaries++
    for(const [id,p] of now){
      check(births.has(id)&&births.get(id)<=at,'Unannounced presence '+id)
      if(!p.offDeck&&p.parentId&&layout.wares.has(p.parentId))check(now.get(p.parentId)?.offDeck===false,'Hidden parent '+id)
      if(!before.has(id)&&at>0)check(births.get(id)===at,'Undeclared arrival '+id)
      for(const x of [before.get(id),after.get(id)])if(x&&p.offDeck!==x.offDeck)
        check(visibility.get(at)?.has(id),'Unexpected visibility change '+id+' at '+at)
      if(!p.offDeck)for(const x of [before.get(id),after.get(id)]){
        if(x&&!x.offDeck&&distance(p.position,x.position)>.01)
          check(permitted.get(at)?.has(id),'Visible jump '+id+' at '+at)
      }
      seen.add(id)
    }
    check(now.size===seen.size&&after.size>=now.size,'Lost identity at '+at)
  }
  return stats
}

export function auditTransfers(manifest){
  const cases=[],failures=[]
  for(const {spec,source} of savedCases(manifest)){
    try{
      const m=makeRecording(source)
      if(m.count!==spec.steps||(m.cues.at(-1).issue?m.cues.length:undefined)!==spec.stop?.step)
        throw Error('Unexpected recording boundary')
      cases.push({name:spec.name,sha256:spec.sha256,...inspectTransfers(m)})
    }catch(e){failures.push({name:spec.name,error:e.message})}
  }
  const totals={}
  for(const c of cases)for(const [key,n] of Object.entries(c))if(typeof n==='number')totals[key]=(totals[key]??0)+n
  return {cases,failures,totals}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {values:{manifest,out}}=parseArgs({options:{manifest:{type:'string'},out:{type:'string'}}})
  const result=auditTransfers(manifest)
  console.log(result.cases.length,result.totals,result.failures)
  if(out){
    mkdirSync(out,{recursive:true})
    writeFileSync(resolve(out,'transfers.json'),JSON.stringify(result,null,2)+'\n')
  }
  if(result.failures.length)process.exitCode=1
}
