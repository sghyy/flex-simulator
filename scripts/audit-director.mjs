// node --experimental-strip-types scripts/audit-director.mjs
// Fixed windows and independent visibility checks, without rendering or a GPU.
import { Box3, PerspectiveCamera, Ray, Vector3 } from 'three'
import { createLibrary } from '../src/flex/playback/library.ts'
import { replayQuery } from '../src/flex/playback/query.ts'
import { replayPresentation } from '../src/flex/playback/observers.ts'
import { replayDirector } from '../src/world/replayDirector.ts'

const point = a => a && new Vector3(a[0],a[2],-a[1]).multiplyScalar(.001)
const noop = () => {}
// Direction changes after a 2% excursion, ignoring tiny interpolation steps.
function reversal(trend,value) {
  trend.peak ??= value
  const delta=value-trend.peak
  if(Math.abs(delta)<trend.peak*.02){
    if(trend.sign*delta>0)trend.peak=value
    return 0
  }
  const turn=trend.sign && trend.sign!==Math.sign(delta)
  trend.sign=Math.sign(delta)
  trend.peak=value
  return turn?1:0
}
const library = createLibrary()
await library.ready
// Pixel coverage of a 10 mm vertical marker at the current contact site.
const fine = new Set(['fit','seat','hold','touch','grasp','release','aspirate','dispense','blowout'])
const sizes = [[1280,800],[390,760],[720,360]]
const stats = sizes.map(()=>({frames:0,clipped:0,blocked:0,clear:0,degrees:0,overlap:0,zoom:0,zoomDelta:0,fast:0,switches:0,cost:[],inset:0,contacts:0,pixels:0,reversals:0,scaleTravel:0,scaleReversals:0}))
for(const {id} of library.entries.filter(e=>e.builtin)) {
  const movie = await library.recording(id)
  const clock = {time:0,playing:true,speed:1,reversed:false}
  const query = replayQuery(movie,()=>clock.time)
  const windows = movie.cues.filter(c=>c.end-c.start>250 && query.getCurrentAction(c.start).actor)
  if(!windows.length) continue
  for(let i=0;i<16;i++) {
    const start = windows[Math.floor(windows.length*(i+.5)/16)].start
    clock.speed = [1,1,2,4][i%4]
    clock.reversed = i===6
    const span = 10000*clock.speed
    const base = Math.max(0, Math.min(start-750,movie.duration-span))
    const viewers = sizes.map(([w,h],index)=>{
      const camera = new PerspectiveCamera(32,w/h,.007,18)
      const canvas = {clientWidth:w,clientHeight:h}
      const view = {controls:{target:new Vector3(),dispatchEvent:noop},halt:noop,bookmark:()=>noop}
      const {port,publish} = replayPresentation(()=>({clock,query,highlight:noop,locate:(id,well)=>
        point(well?space.getWell(id,well)?.top:space.getBounds(id)?.center)}),noop)
      const d = replayDirector({port,view,camera,canvas,viewer:true,invalidate:noop,changed:noop,diagnostics:()=>true})
      d.enter()
      d.setInfo(false)
      return {d,camera,publish,w,h,s:stats[index],view,trend:{},scale:{}}
    })
    let space
    for(let j=0;j<200;j++) {
      const from = clock.time
      clock.time = base+(clock.reversed?200-j:j)*50*clock.speed
      space = query.spaceAt()
      const {actor,subject,well} = query.getCurrentAction()
      const a = actor && (space.getAnchor(actor,'jawCenter')??space.getAnchor(actor,'A1'))
      const b = a && (space.getAnchor(actor,'H12')??space.getAnchor(actor,'H1')??a)
      const tool = a && point(a).lerp(point(b),.5)
      const item = subject && point((well && space.getWell(subject,well)?.top) || space.getBounds(subject)?.center)
      const points = [tool,item].filter(Boolean)
      const boxes = space.ids().flatMap(id=>{
        if(id===actor || id===subject) return []
        const box = space.getBounds(id)
        return box?[new Box3().setFromPoints([point(box.min),point(box.max)])]:[]
      })
      const contact=fine.has(query.getCurrentPhase()?.kind)
      for(const {d,camera,publish,w,h,s,view,trend,scale} of viewers) {
        publish(j?'tick':'seek',from)
        const q = camera.quaternion.clone(), angle = d.angle, zoom=camera.zoom
        const t = performance.now()
        d.tick(1000+j*50)
        s.cost.push(performance.now()-t)
        if(j) {
          const degrees = q.angleTo(camera.quaternion)*180/Math.PI
          s.degrees+=degrees
          s.zoomDelta+=Math.abs(zoom-camera.zoom)
          if(degrees>4)s.fast++
          if(angle!==d.angle)s.switches++
        }
        s.reversals+=reversal(trend,camera.zoom)
        // Include physical dolly movement. Magnification at the focal plane
        // is proportional to zoom / camera distance for fixed FOV and canvas.
        const size=camera.zoom/camera.position.distanceTo(view.controls.target)
        if(j) s.scaleTravel+=Math.abs(Math.log(size/scale.last))
        scale.last=size
        s.scaleReversals+=reversal(scale,size)
        if(d.inset)s.inset++
        if(!tool || !item) continue
        if(contact) {
          const v=item.clone().project(camera)
          const end=item.clone().add(new Vector3(0,.01,0)).project(camera)
          s.pixels+=Math.hypot((v.x-end.x)*w,(v.y-end.y)*h)/2
          s.contacts++
        }
        s.frames++
        s.zoom+=camera.zoom
        const clipped = points.some(p=>{
          const v=p.clone().project(camera), y=(1-v.y)*h/2
          return Math.abs(v.x)>.94 || Math.abs(v.z)>1 || y<64 || y>h-164
        })
        if(boxes.some(b=>points.some(p=>b.containsPoint(p)))) s.overlap++
        const blocked = points.some(p=>{
          const line = new Ray(camera.position,p.clone().sub(camera.position).normalize())
          return boxes.some(box=>{
            const hit=line.intersectBox(box,new Vector3())
            return !box.containsPoint(p) && hit && hit.distanceTo(camera.position)+.002<p.distanceTo(camera.position)
          })
        })
        if(clipped)s.clipped++
        if(blocked)s.blocked++
        if(!blocked&&!clipped)s.clear++
      }
    }
    for(const {d} of viewers)d.dispose()
  }
}
for(const [i,{cost,degrees,zoom,zoomDelta,pixels,scaleTravel,...counts}] of stats.entries()){
  if(!counts.frames)throw Error('No paired targets')
  cost.sort((a,b)=>a-b)
  console.log(sizes[i].join('x'),JSON.stringify({...counts,ticks:cost.length,degrees:Math.round(degrees),
    scaleTravel:+scaleTravel.toFixed(2),px10:+(pixels/counts.contacts).toFixed(3),zoom:+(zoom/counts.frames).toFixed(3),zoomDelta:+zoomDelta.toFixed(2),p95ms:+cost[Math.floor(cost.length*.95)].toFixed(3)}))
}

// Controlled foreground crossing. The benchmark above may contain no
// sustained, avoidable obstructions. Measure actual rays during the blend.
function crossing(duration) {
  const clock={time:0,playing:true,speed:1}
  const camera=new PerspectiveCamera(32,1.6,.007,18)
  const canvas={clientWidth:1280,clientHeight:800}
  const view={controls:{target:new Vector3(),dispatchEvent:noop},halt:noop,bookmark:()=>noop}
  const point=new Vector3(.232,.05,-.24)
  const box=new Box3(new Vector3(.225,.06,-.10),new Vector3(.265,.18,-.07))
  const blocked=t=>t>=500 && t<500+duration
  const action={step:1,route:'motion',subject:'subject',objects:['subject']}
  const query={
    getCurrentAction:()=>action,getCurrentPhase:noop,eventsBetween:()=>[],
    getHardwareId:noop,moduleIds:[],durationMs:5000,
    spaceAt:t=>({ids:()=>blocked(t)?['object']:[],getBounds:()=>({min:[225,70,60],max:[265,100,180]})}),
  }
  const {port,publish}=replayPresentation(()=>({clock,query,highlight:noop,locate:()=>point}),noop)
  const d=replayDirector({port,view,camera,canvas,viewer:true,invalidate:noop,changed:noop,diagnostics:()=>false})
  d.enter()
  d.setInfo(false)
  let switches=0, obstructedMs=0
  for(clock.time=0;clock.time<5000;clock.time+=20) {
    const angle=d.angle
    publish(clock.time?'tick':'seek',clock.time-20)
    d.tick(1000+clock.time)
    if(angle!==d.angle)switches++
    const ray=new Ray(camera.position,point.clone().sub(camera.position).normalize())
    if(blocked(clock.time) && ray.intersectsBox(box))obstructedMs+=20
  }
  d.dispose()
  return {duration,switches,obstructedMs}
}
console.log('Controlled crossings (ms)',crossing(200),crossing(3000))
