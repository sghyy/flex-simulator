import { home, leg, type RigPose, type RigAxis } from './gantry.ts'
import { plus, minus, planGripperTransfer, jawCenterMm, type Point } from './gripper.ts'
import { axisMotion, readerMotion } from './controls.ts'
import { timing } from './timing.ts'
import { touchPath } from './touch.ts'
import { caption, clip, sampleAt, sequence, type MotionClip, type Caption } from '../timeline/clip.ts'
import { transferPhases, axisLabel } from './segments.ts'
import { carryDifferences, type CarryPreview } from './carryDifference.ts'
import { manualHandoff, type Handoff } from './handoff.ts'
import { InstanceTree } from '../runtime/instances.ts'
import model from '../../../data/kinematics/anchors.json' with { type: 'json' }
import { t } from '../../i18n.ts'
import { addressOrigin, placementFor, type Placement, type ReplayLayout } from '../playback/layout.ts'
import { displayTips, returnTips, stageOrigin, toolGeometry, wellReference, type PositionReference, type Side, type TipGroup } from './tips.ts'
import { addRacks, setRackState, type Inventory, type RackState } from './tipInventory.ts'
export type Target = { speed?:number; pipetteId?:string; labwareId?:string; wellName?:string; forceDirect?:boolean; minimumZHeight?:number }
type RecordedLocation = { x:number; y:number; z:number }
type Pick = Target & {labwareId:string;wellName:string;pipetteId:string}


const [closed, open] = model.parts.grip.joints.jaws.rangeMm
const axes = { x: 'x', y: 'y', leftZ: 'left', rightZ: 'right', extensionZ: 'extension' } as const
const visibleAxis = (x: string): x is RigAxis => Object.hasOwn(axes,x)
type Place = Placement & { held?: boolean }
export type ScenePose = Inventory & {
  handoff?:Handoff
  carryPreview?: CarryPreview
  pose: RigPose
  jawWidthMm: number
  objects: ReadonlyMap<string,Place>
  readers: ReadonlyMap<string,Point>
  tips: Partial<Record<Side,TipGroup>>
  /** The recorded tool reference is independent of the scene inventory. */
  tipReference: Partial<Record<Side,number>>
  ejector: Record<Side,number>
}
type Part = {start: number; origin:number; offset:number; action:MotionClip<ScenePose>}
type Tool = Side | 'extension'

export function xyz(o: any): Point {
  if (![o?.x,o?.y,o?.z].every(Number.isFinite)) throw Error(t('缺少三维终点','Missing XYZ endpoint'))
  return [o.x,o.y,o.z]
}
const offset = (o: any): Point => o == null ? [0,0,0] : xyz(o)
const speedOf = (c: Target) => typeof c.speed === 'number' && c.speed > 0 ? c.speed : undefined
const mix = (a:number,b:number,f:number) => a + (b-a)*f

function placed(nodes:ScenePose['objects'],id:string,to:Place) {
  return new InstanceTree(nodes).reparent(id,to).snapshot()
}

const zero: Point = [0,0,0]

/** Compile only scene transforms, never device commands. Segments are absolute
 * samples, and the immutable object maps survive reverse/out-of-order seeks. */
export function createActions(layout: ReplayLayout) {
  const linked = !!layout.assembly.left?.part.startsWith('head')
  const nozzles = {left:toolGeometry(layout,'left'),right:toolGeometry(layout,'right')}
  const wellAnchors = new Map<string,PositionReference>()
  function wellAnchor(id?:string):PositionReference {
    if(!id)return 'primary'
    const known=wellAnchors.get(id)
    if(known)return known
    const definition=layout.wares.get(id)?.definition
    if(!definition)return 'primary'
    const anchor=wellReference(definition)
    wellAnchors.set(id,anchor)
    return anchor
  }
  const readers = new Map<string,Point>()
  for (const [id,slot] of layout.modules) if(layout.assembly[slot]?.part==='reader')
    readers.set(id, plus(model.parts.reader.anchors.labwareSeat,zero))
  const rackIds = (ids:Iterable<string>) =>
    [...ids].filter(id => layout.wares.get(id)?.definition.parameters?.isTiprack)
  const first:ScenePose = {
    pose:home, jawWidthMm:closed, objects:new Map(layout.initial), readers,
    tips:{},tipReference:{},ejector:{left:0,right:0},
    ...addRacks({inventory:new Map(),missing:new Map()},rackIds(layout.initial.keys())),
  }
  const keys:Part[]=[]
  let frame=first, origin=0, elapsed=0
  let current: {side:Tool; id?:string; ware?:string; well?:string; anchor?:PositionReference; point?:Point} | undefined

  let parts:MotionClip<ScenePose>[]=[]
  function push(action: MotionClip<ScenePose>){
    parts.push(action)
    keys.push({start:origin+elapsed,origin,offset:elapsed,action})
    frame=action.endState
    elapsed+=action.duration
  }
  function append(duration:number, sample:(base:ScenePose,ms:number)=>Partial<ScenePose>,
    name:Caption=caption('state','状态','State'),event?:Caption,phases?:ReturnType<typeof transferPhases>) {
    const base=frame
    const action=clip(duration,ms=>({...base,...sample(base,ms)}),name,event?[{...event,at:duration}]:[])
    push(phases?{...action,...phases}:action)
  }
  function set(change:Partial<ScenePose>,event?:Caption) {append(0,()=>change,event,event)}
  function hold(duration:number,name:Caption) {append(duration,()=>({}),name)}
  function positionOf(id:string):Point|undefined {return frame.objects.get(id)?.position}
  function annotate(event:Caption) {set({},event)}
  /** Move to the recorded centre before compiling a vertical probe. The low
   * point belongs to the animation alone. Restore the recorded reference. */
  function probe(p:Pick,center:Point,low:number,estimated:boolean) {
    const side=sideOf(p),anchor=wellAnchor(p.labwareId)
    target(p,side,center,false,undefined,anchor)
    const rest=frame.pose[side]
    if(low<center[2]){
      move({[side]:rest+low-center[2]},speedOf(p),undefined,estimated?
        caption('probe','探测 · 示意','Probe · illustrative'):caption('probe','探测','Probe'))
      move({[side]:rest},speedOf(p),undefined,caption('probeReturn','探测收回','Probe return'))
    }
  }
  /** A tracking stroke owns one time interval. Never add a second travel
   * duration to this interval. Its endpoints share the same reference. */
  function trackStroke(p:Pick,from:Point,to:Point,duration:number,delay:number,name:Caption) {
    const side=sideOf(p),anchor=wellAnchor(p.labwareId)
    target(p,side,from,false,undefined,anchor)
    const [x,y,z]=minus(to,reference(side,anchor))
    if(delay>0)hold(delay,caption('trackingDelay','起点吸排','Stationary start'))
    const travel=duration-delay
    append(travel,(base,ms)=>{
      const u=Math.min(1,ms/travel)
      const pose={...base.pose,x:mix(base.pose.x,x,u),y:mix(base.pose.y,y,u),
        [side]:mix(base.pose[side],z,u)}
      if(linked)pose.right=pose.left
      return {pose}
    },{...name,kind:'tracking',label:'移动'+name.label,en:name.en+' while moving'})
    current={side,id:p.pipetteId,ware:p.labwareId,well:p.wellName,anchor,point:to}
  }
  function move(pose:Partial<RigPose>, speed?:number, preview?:ScenePose['tips'],label?:Caption) {
    const target={...frame.pose,...pose}
    if(linked)target.right=target.left
    if(!Object.values(target).every(Number.isFinite))throw Error(t('缺少移动位置','Missing movement coordinates'))
    const path=leg(frame.pose,target,linked,speed)
    if(path)append(path.duration,(base,ms)=>({
      pose:path.at(ms),tips:preview && path.duration-ms<=180 ? preview : base.tips,
    }),label??axisLabel(frame.pose,target))
  }
  function park(name:'home'|'retract'|'front'|'front96', selection?:string[]) {
    const selected=selection?.filter(visibleAxis)
    if (selection?.length && !selected?.length) return
    const path=axisMotion(frame.pose,name,linked,linked,selected)
    if(path.duration)append(path.duration,(_,ms)=>({pose:path.sample(ms)}),path.segments[0])
    current=undefined
  }
  function jaw(width:number) {
    if(!layout.assembly.extension) throw Error(t('缺少夹爪模型','Missing gripper mesh'))
    if(frame.jawWidthMm!==width)append(timing.jaw,(base,ms)=>{
      const u=ms/timing.jaw
      return {jawWidthMm:mix(base.jawWidthMm,width,u*u*(3-2*u))}
    },caption('jaw','夹爪开合','Jaws'))
  }
  function introduce(index:number) {
    const incoming=layout.arrivals.get(index)
    if (!incoming) return
    const objects=new Map(frame.objects)
    for (const {id,location,offsetId,stored} of incoming) {
      const ware=layout.wares.get(id)!
      const place=placementFor(layout,ware,location,objects,offsetId)
      objects.set(id,stored ? {...place, offDeck:true} : place)
    }
    set({objects,...addRacks(frame,rackIds(incoming.map(item=>item.id)))},caption('arrival','物件出场','Object appears'))
  }

  function refreshPlacement(id:string, offsetId?:string) {
    const old=frame.objects.get(id)
    if (!old) throw Error(t('耗材尚未出现','Labware has not appeared')+' · '+id)
    // Reload preserves ID, attachment and vacancies. Only the recorded
    // calibration changes, relative to the mount's current position.
    if (old.offsetId===offsetId) return
    const oldOffset=layout.offsets.get(old.offsetId ?? '') ?? zero
    const newOffset=layout.offsets.get(offsetId ?? '') ?? zero
    const position=plus(old.position,minus(newOffset,oldOffset))
    set({objects:placed(frame.objects,id,{...old,offsetId,position})})
  }

  function wareOf(id:string) {
    const w=layout.wares.get(id)
    if(!w || !frame.objects.has(id))throw Error(t('未找到当前耗材','Missing current labware')+' · '+id)
    return w
  }
  function sideOf(c:{pipetteId:string}):Side {
    const side=layout.pipettes.get(c.pipetteId)
    if(side!=='left'&&side!=='right')throw Error(t('未找到移液器','Missing instrument'))
    return side
  }
  function highest(id?:string) {
    if(id)return frame.objects.get(id)!.position[2]+wareOf(id).height
    let z=layout.top
    for (const [key,place] of frame.objects)
      if(!place.offDeck) z=Math.max(z,place.position[2]+wareOf(key).height)
    return z
  }
  function select(side:Tool) {
    if(current && current.side!==side) move({[current.side]:0})
  }
  function reference(side:Tool,origin:PositionReference='primary'):Point {
    if (side==='extension') return jawCenterMm(home)
    return minus(nozzles[side][origin],[0,0,frame.tipReference[side]??0])
  }
  function target(c:Target,side:Tool,point:Point,direct=false,preview?:ScenePose['tips'],anchor?:PositionReference) {
    select(side)
    const {labwareId,wellName,forceDirect,minimumZHeight}=c
    const marker=reference(side,anchor)
    const [x,y,z]=minus(point,marker)
    const same=!!labwareId && !!wellName && current?.side===side && current.ware===labwareId
    const speed=speedOf(c)
    if (direct || forceDirect || (same && current?.well===wellName)) {
      move({x,y,[side]:z},speed,preview)
    } else {
      // Display reconstruction from Opentrons 10.1.0 _move_types and waypoints.
      // Never synthesize a full home between two targets.
      const minZ=Math.max(highest(same ? labwareId : undefined),minimumZHeight??0)
      const via=Math.min(0,Math.max(frame.pose[side],z,minZ+(same?5:10)-marker[2]))
      move({[side]:via},speed)
      move({x,y},speed)
      move({[side]:z},speed,preview)
    }
    current={side,id:c.pipetteId,ware:labwareId,well:wellName,anchor,point}
  }

  function translate(p:Target & {axis?:string;distance?:number;coordinates?:RecordedLocation;destination?:RecordedLocation},
    side:Tool,position:unknown,relative:boolean,referenceKind:PositionReference|'well'='primary') {
    if(side!=='left'&&side!=='right'&&side!=='extension')throw Error(t('未知挂载位','Unknown mount'))
    const dest=position??p.destination??p.coordinates
    if(!dest&&relative){
      const key=p.axis==='z'?side:p.axis
      if(!key||![side,'x','y'].includes(key))throw Error(t('未知轴','Unknown axis'))
      select(side)
      move({[key]:frame.pose[key as keyof RigPose]+Number(p.distance)},speedOf(p))
      current={side}
      return
    }
    const end=xyz(dest)
    let anchor=referenceKind==='well'?wellAnchor(p.labwareId):referenceKind
    // The virtual mover adds the delta to its last recorded point. Retain
    // that basis only when the same tool and all three coordinates corroborate it.
    const {axis,distance}=p
    if(relative && current?.side===side && current.id===p.pipetteId && current.point && current.anchor &&
       typeof distance==='number' && (axis==='x'||axis==='y'||axis==='z')){
      const component=axis==='x'?0:axis==='y'?1:2
      if(current.point.every((value,i)=>Math.abs(end[i]-value-(component===i?distance:0))<=1e-6))
        anchor=current.anchor
    }
    target(p,side,end,relative,undefined,anchor)
  }

  function touch(p:Pick & {radius?:number;mmFromEdge?:number},position:unknown) {
    const side=sideOf(p),center=xyz(position),anchor=wellAnchor(p.labwareId)
    target({...p,speed:undefined},side,center,false,undefined,anchor)
    const placement=frame.objects.get(p.labwareId)
    const path=touchPath(center,wareOf(p.labwareId).definition,p.wellName,side,
      placement?.slot,layout.modules.values(),p.radius,p.mmFromEdge)
    const marker=reference(side,anchor)
    for(const point of path) {
      const [x,y]=minus(point,marker)
      move({x,y},speedOf(p),undefined,caption('touch','沿孔壁轻触','Touch tip'))
    }
  }

  function byAxis(map:Record<string,number>,cp:Record<string,number>|undefined,relative:boolean,speed?:number) {
    const change:Partial<RigPose>={}
    if(!map) throw Error(t('缺少轴位姿','Missing axis map'))
    // An XY-only axis map uses the LEFT mount's deck reference, not the carriage
    // origin (10.1.0 GantryMover.pick_mount_from_axis_map). An explicit critical
    // point replaces the nozzle offset while retaining the selected mount.
    const zAxis=Object.keys(map).find(k=>k==='leftZ'||k==='rightZ'||k==='extensionZ')??'leftZ'
    const side=axes[zAxis]
    const mark=cp?plus(plus(stageOrigin,model.mounts[side]),[cp.x,cp.y,cp[zAxis]]):reference(side)
    for(const [axis,value] of Object.entries(map)) if(visibleAxis(axis)){
      const field=axes[axis]
      const origin=field==='x'?mark[0]:field==='y'?mark[1]:field===side?mark[2]:reference(field)[2]
      change[field]=relative ? frame.pose[field]+(value as number) : (value as number)-origin
    }
    move(change,speed)
    current=undefined
  }

  function transfer(p:{labwareId:string;newLocation:any;strategy?:string;pickUpOffset?:RecordedLocation;dropOffset?:RecordedLocation},offsetId?:string) {
    const ware=wareOf(p.labwareId)
    const old=frame.objects.get(ware.id)!
    const chute=p.newLocation==='wasteChuteLocation' || p.newLocation?.addressableAreaName==='gripperWasteChute'
    const to=chute?{position:addressOrigin('gripperWasteChute'),offDeck:true}:placementFor(layout,ware,p.newLocation,frame.objects,offsetId)
    if(p.strategy==='usingGripper') {
      if(old.offDeck||(to.offDeck&&!chute))throw Error(t('缺少夹取位置','Missing gripper location'))
      if(!layout.assembly.extension)throw Error(t('缺少夹爪模型','Missing gripper mesh'))
      park('retract')
      const pickup=plus(ware.grip,offset(p.pickUpOffset))
      const plan=planGripperTransfer({
        start:frame.pose, source:old.position,destination:chute?minus(to.position,ware.grip):to.position,
        pickup, drop:plus(ware.grip,offset(p.dropOffset)), holdThroughSeat:!chute,
        widthMm:ware.width,initialJawWidthMm:frame.jawWidthMm,hasHead:linked,
      })
      const release=plan.stages.find(s=>s.phase==='release')?.endMs??plan.duration
      const phases=transferPhases(plan.stages,chute?release:undefined)
      const preview=carryDifferences(ware,old.position,chute?undefined:to.position,pickup,plan,phases.events)
      append(plan.duration,(base,ms)=>{
        const v=plan.at(ms)
        const carried:Place={position:v.positionMm,offDeck:false,held:true}
        const next=v.hold==='carried'||(chute && ms<release)?carried:to
        return {pose:v.pose,jawWidthMm:v.jawWidthMm,carryPreview:preview?.(v,ms),
          objects:v.hold==='source'?base.objects:placed(base.objects,ware.id,next)}
      },undefined,undefined,phases)
      current={side:'extension'}
    } else if(p.strategy==='manualMoveWithPause'||p.strategy==='manualMoveWithoutPause'){
      push(manualHandoff(frame,placed(frame.objects,ware.id,to),ware.id))
      current=undefined
    } else {
      throw Error(t('缺少或未知转移策略','Missing or unknown transfer strategy')+' · '+ware.id+' · strategy')
    }
  }

  // Shuttle and payload share one interval, accounted for by the module track.
  // While visible, the carrier is seated in the module's local coordinates.
  // Its GLB clip adds the shuttle displacement after this projection.
  function manualRetrieve(id:string,moduleId:string){
    const item=wareOf(id)
    const stock=placed(frame.objects,id,placementFor(layout,item,{moduleId}))
    // This command reveals a stored branch at the module inventory boundary.
    append(timing.manual,(_,ms)=>ms<timing.manual?{}:{objects:stock},
      caption('retrieve','人工取出','Manual retrieval'),caption('release','放置到位','Placed'))
    current=undefined
  }
  function shuttle(id:string,moduleId:string,store:boolean,manual:boolean) {
    const ware=wareOf(id)
    if(!layout.modules.has(moduleId))throw Error(t('未找到堆栈模块','Missing stacker module'))
    const atShuttle=placementFor(layout,ware,{moduleId})
    const destination={...atShuttle,offDeck:store}
    const atBoundary=placed(frame.objects,id,destination)
    const duration=manual&&store?timing.manual:timing.shuttle
    const label=store?caption('store','收回载具','Store carrier'):caption('retrieve','送出载具','Retrieve carrier')
    append(duration,(_,ms)=>store&&ms<duration?{}:{objects:atBoundary},label,label)
  }

  function reader(id:string,opening:boolean) {
    const slot=layout.modules.get(id)
    if(!slot||!frame.readers.has(id)||!layout.assembly.extension)
      throw Error(t('缺少读板仪或夹爪','Missing reader or gripper'))
    const dock=opening?model.parts.reader.anchors.lidDock:model.parts.reader.anchors.labwareSeat
    if(Math.hypot(...minus(dock,frame.readers.get(id)!))<1e-6)return
    park('retract')
    const {plan}=readerMotion(slot,opening,frame.jawWidthMm,linked,frame.pose)
    const origin=model.mounts[slot as keyof typeof model.mounts]
    append(plan.duration,(base,ms)=>{
      const v=plan.at(ms)
      return {pose:v.pose,jawWidthMm:v.jawWidthMm,readers:new Map(base.readers).set(id,minus(v.lidMm,origin))}
    },undefined,undefined,transferPhases(plan.stages))
    current={side:'extension'}
  }

  function pickup(p:Pick) {
    const side=sideOf(p)
    const n=nozzles[side]
    const rack=wareOf(p.labwareId)
    const {group,seat,stock,differences}=displayTips(rack,side,n,p.wellName!,frame)
    const center=plus(frame.objects.get(rack.id)!.position,seat)
    target(p,side,center)
    const seatPose={...frame.pose}
    const fitted={...seatPose,[side]:seatPose[side]-n.overlap}
    if(linked)fitted.right=fitted.left
    const path=leg(seatPose,fitted,linked)!
    append(path.duration,(base,ms)=>{
      const pose=path.at(ms)
      return {pose,ejector:{...base.ejector,[side]:Math.max(0,n.rise+fitted[side]-pose[side])}}
    },caption('fit','压入','Seat'))
    append(timing.seatHold,()=>({}),caption('hold','短暂停留','Hold'))
    set({...stock,tips:{...frame.tips,[side]:group},tipReference:{...frame.tipReference,[side]:group.length}},
      {...caption('attach','枪头转挂','Tips attached'),differences})
    move({[side]:0})
    current=undefined
  }

  function drop(p:Target & {pipetteId:string},inPlace:boolean,point?:RecordedLocation) {
    const side=sideOf(p)
    const n=nozzles[side],group=frame.tips[side]
    const rack=p.labwareId&&wareOf(p.labwareId)
    if(!group)throw Error(t('缺少已挂载的吸头','Missing mounted tip geometry'))
    const tipless={...frame.tips},referenceAfter={...frame.tipReference}
    delete tipless[side]
    delete referenceAfter[side]
    if(rack && rack.definition.parameters?.isTiprack) {
      const {stock,differences,seat,preview}=returnTips(frame,rack,side,n,p.wellName!,group)
      const center=plus(frame.objects.get(rack.id)!.position,seat)
      target(p,side,minus(center,[0,0,group.length+n.overlap]),false,
        differences.length ? {...frame.tips,[side]:{...group,matches:preview}} : undefined)
      set({...stock,tips:tipless,tipReference:referenceAfter},
        {...caption('release','枪头归位','Tips returned'),differences})
      const path=leg(frame.pose,{...frame.pose,[side]:frame.pose[side]+n.overlap,
        ...(linked?{right:frame.pose[side]+n.overlap}:{})},linked)!
      append(path.duration,(base,ms)=>{
        const pose=path.at(ms)
        return {pose,ejector:{...base.ejector,[side]:Math.max(0,n.rise+base.pose[side]-pose[side])}}
      },caption('release','退出','Withdraw'))
    } else {
      if(!inPlace)target(p,side,xyz(point),false,undefined,wellAnchor(p.labwareId))
      const depth=group.length+n.overlap
      const duration=Math.sqrt(2*depth/9810)*1000
      append(duration,(base,ms)=>{
        const fall=depth*(ms/duration)**2
        return {tips:{...base.tips,[side]:{...group,fall}},ejector:{...base.ejector,[side]:Math.max(0,n.rise-fall)}}
      },caption('fall','脱落','Release'))
      set({tips:tipless,tipReference:referenceAfter},caption('detach','枪头脱离','Tips detached'))
    }
    // The homeAfter flag refers to the hidden plunger. Keep the current mount
    // in view until the next segment requests a lift or switches tools.
    current={side}
  }

  function configure(side:Side,configuration:Record<string,unknown>) {
    nozzles[side]=toolGeometry(layout,side,configuration)
    current=undefined
  }
  function vacancies(id:string,wells:string[],state:RackState,step:number) {
    wareOf(id)
    set(setRackState(frame,id,wells,state,step),caption('inventory','枪头库存更新','Tip inventory updated'))
  }
  function checkpoint(){
    const previous=frame,count=keys.length,tool=current,oldOrigin=origin,oldElapsed=elapsed,oldParts=parts,oldNozzles={...nozzles}
    return ()=>{ keys.length=count; frame=previous; origin=oldOrigin; elapsed=oldElapsed; parts=oldParts; current=tool; Object.assign(nozzles,oldNozzles) }
  }
  function begin(start:number,index:number){
    origin=start
    elapsed=0
    parts=[]
    introduce(index)
  }
  function finish(){
    return parts.length?sequence(...parts):undefined
  }
  function sample(ms:number):ScenePose {
    let lo=0,hi=keys.length
    while(lo<hi) {
      const mid=(lo+hi)>>>1
      if(keys[mid].start<=ms)lo=mid+1
      else hi=mid
    }
    if(!lo)return first
    const key=keys[lo-1]
    return sampleAt(key.action,ms,key.origin,key.offset)
  }
  return {sample,begin,finish,checkpoint,hold,touch,probe,trackStroke,positionOf,annotate,manualRetrieve,objects:()=>frame.objects,
    translate,byAxis,transfer,pickup,drop,reader,shuttle,park,
    jaw,sideOf,configure,vacancies,refreshPlacement,open,closed}
}
