import { Box3, MathUtils, Ray, Vector3, type PerspectiveCamera } from 'three'
import type { PresentationFrame } from '../flex/playback/observers.ts'
import type { SpatialSnapshot } from '../flex/runtime/space.ts'

type World = (v:Vector3)=>Vector3
type Pose = {eye:Vector3;focus:Vector3;zoom:number}
type Sample = {points:Vector3[]; boxes:Box3[]}
const local = ([x,y,z]:readonly number[]) => new Vector3(x,z,-y).multiplyScalar(.001)

export function anchor(space:SpatialSnapshot,id:string,grip:boolean,world:World) {
  const a = space.getAnchor(id,grip ? 'jawCenter' : 'A1')
  if (!a) return
  const b = grip ? a : space.getAnchor(id,'H12') ?? space.getAnchor(id,'H1') ?? a
  return world(local(a).lerp(local(b),.5))
}

function obstacles(space:SpatialSnapshot,world:World,actor?:string,subject?:string) {
  const boxes:Box3[] = []
  for (const id of space.ids()) {
    if (id===subject || id===actor) continue
    const b = space.getBounds(id)
    if (b) boxes.push(new Box3().setFromPoints([world(local(b.min)),world(local(b.max))]))
  }
  return boxes
}

// Read only the next contiguous movement. Never use the live projection as
// evidence for a future pose or look through a stop, wrap or preview boundary.
export function preview(f:PresentationFrame,world:World) {
  const {action,query,timeMs,reversed,loop,previewEnd} = f
  const samples:Sample[] = []
  if (!f.playing || !action.actor || action.pause || action.issue) return samples
  const limit = reversed ? loop?.start ?? 0 : Math.min(loop?.end ?? query.durationMs,
    previewEnd!=null && previewEnd>=timeMs ? previewEnd : Infinity)
  const horizon = Math.min(1100,570*f.speed,Math.abs(limit-timeMs))
  for (const fraction of [.4,1]) {
    const ms = timeMs+(reversed ? -1 : 1)*horizon*fraction
    if (ms===timeMs) break
    const next = query.getCurrentAction(ms)
    if (Math.abs(next.step-action.step)>1 || next.actor!==action.actor || next.issue || next.pause) break
    const s = query.spaceAt(ms)
    const tool = anchor(s,action.actor,action.actor===query.getHardwareId('extension'),world)
    if (!tool) break
    const points = [tool]
    if (next.subject && next.subject!==next.actor) {
      const item = (next.well ? s.getWell(next.subject,next.well)?.top : undefined) ?? s.getBounds(next.subject)?.center
      if (item) points.push(world(local(item)))
    }
    samples.push({points,boxes:obstacles(s,world,next.actor,next.subject)})
  }
  return samples
}

// Approximate visible area, rather than switching on a single grazing hit.
// The central ray has twice the weight of each peripheral ray.
export function obstruction(eye:Vector3, {points,boxes}:Sample) {
  const ray = new Ray(eye), hit = new Vector3(), end = new Vector3()
  let score = 0
  for (const p of points) {
    for (const dx of [0,-.012,.012]) {
      end.copy(p).x += dx
      ray.direction.subVectors(end,eye).normalize()
      const range = eye.distanceTo(end)-.002
      if (boxes.some(b=>!b.containsPoint(p) && ray.intersectBox(b,hit) && hit.distanceTo(eye)<range))
        score += dx===0 ? .5 : .25
    }
  }
  return score/points.length
}

const angles = ['front','high','left','right'] as const
type Angle = typeof angles[number]
export function eyeFor(angle:Angle,base:Vector3,origin:Vector3) {
  const eye = base.clone()
  // Keep all paths in the front pane, below the canopy and left of the display.
  if (angle==='high') eye.y = Math.min(origin.y+.455,base.y+.19)
  if (angle==='left') eye.x = origin.x-.095
  if (angle==='right') eye.x = origin.x+.383
  return eye
}

export function shotSelector() {
  let angle:Angle = 'front', pending:Angle|undefined, since=0, holdUntil=0
  return {
    get angle(){return angle},
    choose(t:number,base:Vector3,origin:Vector3,now:Sample,future:Sample[],cut:boolean) {
      if (t<holdUntil) return
      const score = (a:Angle) => {
        const eye = eyeFor(a,base,origin)
        const ahead = future.reduce((sum,s)=>sum+obstruction(eye,s),0)
        return obstruction(eye,now)+.46*ahead/Math.max(1,future.length)
      }
      const current = score(angle)
      let best = angle, cost = current
      if (current>=.20) for (const a of angles) {
        if (a===angle) continue
        const value = score(a)
        if (value<cost) { best=a; cost=value }
      }
      if (current-cost<.20) { pending=undefined; return }
      if (pending!==best) { pending=best; since=t }
      if (cut || t-since>=300) {
        angle=best
        holdUntil=t+1800
        pending=undefined
      }
    },
  }
}

// Fit in the part of the perspective frustum left between the two HUD bars.
// Also check the interpolated eye: on fast moves it can lag the planned pose.
export function fit(pose:Pose,points:Vector3[],camera:PerspectiveCamera,vertical:number) {
  const forward = pose.focus.clone().sub(pose.eye).normalize()
  const right = forward.clone().cross(camera.up).normalize(), up = right.clone().cross(forward)
  const offset = new Vector3(), tangent = Math.tan(MathUtils.degToRad(camera.fov/2))
  let zoom = pose.zoom
  for (const p of points) {
    offset.subVectors(p,pose.eye)
    const half = offset.dot(forward)*tangent
    if (half>0) zoom = Math.min(zoom,half*camera.aspect*.925/(Math.abs(offset.dot(right))+.003),
      half*vertical*.89/(Math.abs(offset.dot(up))+.003))
  }
  return zoom
}

const precision = new Set(['fit','seat','hold','touch','grasp','release','aspirate','dispense','blowout'])
const approach = new Set(['down','descend','lower'])
const travel = new Set(['approach','lift','carry','xy','direct','withdraw','up','retract','rise'])
type Shot='wide'|'medium'|'detail'|'alert'

// Treat the final approach, contact and brief holds as one shot. Use wall
// time for dwell so accelerated playback doesn't pump the lens every step.
export function shotSize() {
  let shot:Shot='medium', lastClose=-Infinity, movingSince:number|undefined
  return (f:PresentationFrame,t:number,span:number,warning:boolean) => {
    const kind=f.phase?.kind ?? ''
    const near=span<.16
    if (!warning && shot==='alert') shot='detail'
    const wait=f.action.route==='clock' || f.action.route==='annotation'
    if (warning) {
      lastClose=t
      shot='alert'
    } else if (wait) {
      movingSince=undefined
    } else if (near && (precision.has(kind) || approach.has(kind))) {
      lastClose=t
      shot='detail'
    } else if (span>.195 || travel.has(kind)) {
      movingSince ??= t
      if (t-lastClose>2000 && t-movingSince>=500) shot='wide'
    } else if (t-lastClose>2500) shot='medium'
    if (!travel.has(kind) && span<=.195) movingSince=undefined
    return shot
  }
}

export function framing(world:World) {
  const size=shotSize()
  let shot:Shot='medium', playbackTime=0
  const selector = shotSelector()
  let future:Sample[]=[], due=-Infinity, step=0, last:PresentationFrame|undefined
  let points:Vector3[]=[], vertical=1, check=false
  let baseZoom=1, lastRadius=0, lastTime=0
  return {
    get angle(){return selector.angle},
    get shot(){return shot},
    aim(f:PresentationFrame,t:number,current:Vector3[],height:number,warning:boolean) {
      check = t>=due || step!==f.action.step || last?.playing!==f.playing ||
        last?.speed!==f.speed || last.reversed!==f.reversed || last.loop!==f.loop || last.previewEnd!==f.previewEnd
      if (check) {
        step=f.action.step
        due=t+100
        future=preview(f,world)
      }
      // A pause can last minutes. Do not count it as sustained travel.
      if (last?.playing && f.playing) playbackTime+=MathUtils.clamp(t-lastTime,0,150)
      last=f
      vertical=Math.max(.15,1-216/height)
      points=current
      const bounds = new Box3().setFromPoints(current)
      shot=size(f,playbackTime,bounds.getSize(new Vector3()).length(),warning)
      const focus = bounds.getCenter(new Vector3())
      if (future.length) {
        const mid = new Box3().setFromPoints(future.flatMap(s=>s.points)).getCenter(new Vector3())
        focus.add(mid.sub(focus).multiplyScalar(.38).clampLength(0,.075))
      }
      return focus
    },
    plan(pose:Pose,f:PresentationFrame,t:number,space:SpatialSnapshot,origin:Vector3,
      camera:PerspectiveCamera,cut:boolean,hardware?:()=>Box3[]) {
      if (check && (cut || f.playing)) {
        const boxes=obstacles(space,world,f.action.actor,f.action.subject)
        if (hardware) boxes.push(...hardware())
        selector.choose(t,pose.eye,origin,{points,boxes},future,cut)
      }
      pose.eye=eyeFor(selector.angle,pose.eye,origin)
      // Keep the focal length stable. Move along the viewing ray so a
      // close shot preserves the sight line and stays outside the glass.
      const desired = shot==='alert' ? .40 : shot==='detail' ? .51 : shot==='medium' ? .53 : .555
      const elapsed = MathUtils.clamp(t-lastTime,0,100)
      const radius = cut || !lastRadius ? desired :
        MathUtils.lerp(lastRadius,desired,1-Math.exp(-elapsed/(shot==='alert'?160:680)))
      lastTime=t
      lastRadius=radius
      const range = radius/pose.eye.distanceTo(pose.focus)
      const distance = pose.eye.z-pose.focus.z
      const minimum=(origin.z+.125-pose.focus.z)/distance
      pose.eye.lerp(pose.focus,1-Math.max(range,minimum))
      baseZoom=pose.zoom
      const safe=fit(pose,points,camera,vertical)
      pose.zoom = Math.max(.30*baseZoom,safe)
    },
    protect(pose:Pose,camera:PerspectiveCamera) {
      pose.zoom=Math.max(.30*baseZoom,fit(pose,points,camera,vertical))
    },
  }
}
