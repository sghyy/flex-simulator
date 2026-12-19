import { home, leg, travel, type RigPose, type RigAxis } from '../motion/gantry.ts'
import { plus, minus, planGripperTransfer, jawCenterMm, type Point } from '../motion/gripper.ts'
import { planReaderTransfer } from '../motion/readerTransfer.ts'
import model from '../../../data/kinematics/anchors.json' with { type: 'json' }
import { t } from '../../i18n.ts'
import { shuttleCarrier, shuttleMs } from './modules.ts'
import { addressOrigin, placementFor, type Placement, type ReplayLayout } from './layout.ts'
import { displayTips, rackIndex, stageOrigin, toolGeometry, updateVacancies, type Side, type TipGroup, type Vacancies } from './motionTips.ts'
import type { AnalysisCommand } from './types.ts'

export { createMotionView } from './motionView.ts'

const [closed, open] = model.parts.grip.joints.jaws.rangeMm
const axes = { x: 'x', y: 'y', leftZ: 'left', rightZ: 'right', extensionZ: 'extension' } as const
const visibleAxis = (x: string): x is RigAxis => Object.hasOwn(axes,x)
type Place = Placement & { held?: boolean }
type ScenePose = {
  pose: RigPose
  jawWidthMm: number
  objects: ReadonlyMap<string,Place>
  readers: ReadonlyMap<string,Point>
  tips: Partial<Record<Side,TipGroup>>
  ejector: Record<Side,number>
  missing: Vacancies
}
type Part = {start: number; duration: number; at:(ms:number)=>ScenePose}
type Tool = Side | 'extension'

function xyz(o: any): Point {
  if (![o?.x,o?.y,o?.z].every(Number.isFinite)) throw Error(t('缺少三维终点','Missing XYZ endpoint'))
  return [o.x,o.y,o.z]
}
const offset = (o: any): Point => o == null ? [0,0,0] : xyz(o)
const speedOf = (c: AnalysisCommand) => typeof c.params.speed === 'number' && c.params.speed > 0 ? c.params.speed : undefined
const mix = (a:number,b:number,f:number) => a + (b-a)*f

// Only the moving branch of the scene changes. Keep descendants in the same
// relative frame, even when a lid and its parent cross multiple transfers.
function placed(map: ScenePose['objects'], id:string, to:Place): ScenePose['objects'] {
  const from = map.get(id)!
  const delta = minus(to.position,from.position)
  const next = new Map(map).set(id,to)
  const stack = [id]
  for(let i=0;i<stack.length;i++) {
    for (const [child,item] of map) if(item.parentId===stack[i]) {
      if (stack.includes(child)) throw Error(t('挂载关系成环','Cyclic object placement'))
      const parent=next.get(stack[i])!
      next.set(child, {...item, slot:parent.slot && parent.slot+'+',
        position:plus(item.position,delta),offDeck:to.offDeck})
      stack.push(child)
    }
  }
  return next
}

const positions = new Set(['robot/moveTo','moveToCoordinates','moveToWell','moveToAddressableArea',
  'moveToAddressableAreaForDropTip','moveRelative','aspirate','dispense','blowout','touchTip',
  'aspirateWhileTracking','dispenseWhileTracking','liquidProbe','tryLiquidProbe'])
const zero: Point = [0,0,0]

/** Compile only scene transforms, never device commands. Segments are absolute
 * samples, and the immutable object maps survive reverse/out-of-order seeks. */
export function createMotionTrack(layout: ReplayLayout) {
  const linked = !!layout.assembly.left?.part.startsWith('head')
  const nozzles = {left:toolGeometry(layout,'left'),right:toolGeometry(layout,'right')}
  const readers = new Map<string,Point>()
  for (const [id,slot] of layout.modules) if(layout.assembly[slot]?.part==='reader')
    readers.set(id, plus(model.parts.reader.anchors.labwareSeat,zero))
  const first:ScenePose = {
    pose:home, jawWidthMm:closed, objects:new Map(layout.initial), readers,
    tips:{},ejector:{left:0,right:0},missing:new Map(),
  }
  const keys:Part[]=[]
  let frame=first, time=0, ordinal=0
  let current: {side:Tool; ware?:string; well?:string} | undefined

  function append(duration:number, sample:(base:ScenePose,ms:number)=>Partial<ScenePose>) {
    if(!Number.isFinite(duration) || duration<0) throw Error(t('无法重建移动','Invalid visual path'))
    const base=frame
    const at=(ms:number)=>({...base,...sample(base,ms)})
    frame=at(duration)
    const end=frame
    keys.push({start:time,duration,at:ms=>ms>=duration?end:at(ms)})
    time+=duration
  }
  function set(change:Partial<ScenePose>) {append(0,()=>change)}
  function move(pose:Partial<RigPose>, speed?:number) {
    const target={...frame.pose,...pose}
    if(linked)target.right=target.left
    if(!Object.values(target).every(Number.isFinite))throw Error(t('缺少移动位置','Missing movement coordinates'))
    const path=leg(frame.pose,target,linked,speed)
    if(path)append(path.duration,(_,ms)=>({pose:path.at(ms)}))
  }
  function park(name:'home'|'retract'|'front'|'front96', selection?:string[]) {
    const selected=selection?.filter(visibleAxis)
    if (selection?.length && !selected?.length) return
    const path=travel(frame.pose,name,linked,linked,selected)
    if(path.duration)append(path.duration,(_,ms)=>({pose:path.at(ms)}))
    current=undefined
  }
  function jaw(width:number) {
    if(!layout.assembly.extension) throw Error(t('缺少夹爪模型','Missing gripper mesh'))
    if(frame.jawWidthMm!==width)append(180,(base,ms)=>{
      const u=ms/180
      return {jawWidthMm:mix(base.jawWidthMm,width,u*u*(3-2*u))}
    })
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
    set({objects})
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
  function sideOf(c:AnalysisCommand):Side {
    const side=layout.pipettes.get(c.params.pipetteId)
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
  function reference(side:Tool):Point {
    if (side==='extension') return jawCenterMm(home)
    return minus(nozzles[side].primary,[0,0,frame.tips[side]?.length??0])
  }
  function target(c:AnalysisCommand,side:Tool,point:Point,direct=false) {
    select(side)
    const {labwareId,wellName,forceDirect,minimumZHeight}=c.params
    const marker=reference(side)
    const [x,y,z]=minus(point,marker)
    const same=!!labwareId && !!wellName && current?.side===side && current.ware===labwareId
    const speed=speedOf(c)
    if (direct || forceDirect || (same && current?.well===wellName)) {
      move({x,y,[side]:z},speed)
    } else {
      // Display reconstruction from Opentrons 10.1.0 _move_types and waypoints.
      // Never synthesize a full home between two targets.
      const minZ=Math.max(highest(same ? labwareId : undefined),minimumZHeight??0)
      const via=Math.min(0,Math.max(frame.pose[side],z,minZ+(same?5:10)-marker[2]))
      move({[side]:via},speed)
      move({x,y},speed)
      move({[side]:z},speed)
    }
    current={side,ware:labwareId,well:wellName}
  }

  function translate(c:AnalysisCommand) {
    const {commandType:type,params:p,result:r}=c
    const side:Tool=type==='robot/moveTo'?p.mount:sideOf(c)
    if(side!=='left'&&side!=='right'&&side!=='extension')throw Error(t('未知挂载位','Unknown mount'))
    const dest=r.position??p.destination??p.coordinates
    if(!dest&&type==='moveRelative'){
      const key=p.axis==='z'?side:p.axis
      if(![side,'x','y'].includes(key))throw Error(t('未知轴','Unknown axis'))
      select(side)
      move({[key]:frame.pose[key as keyof RigPose]+p.distance},speedOf(c))
      current={side}
      return
    }
    const end=xyz(dest)
    target(c,side,end,type==='moveRelative')
  }

  function byAxis(c:AnalysisCommand) {
    const relative=c.commandType==='robot/moveAxesRelative'
    const change:Partial<RigPose>={}
    const map=c.params.axis_map
    if(!map) throw Error(t('缺少轴位姿','Missing axis map'))
    // An XY-only axis map uses the LEFT mount's deck reference, not the carriage
    // origin (10.1.0 GantryMover.pick_mount_from_axis_map). An explicit critical
    // point replaces the nozzle offset while retaining the selected mount.
    const zAxis=Object.keys(map).find(k=>k==='leftZ'||k==='rightZ'||k==='extensionZ')??'leftZ'
    const side=axes[zAxis]
    const cp=c.params.critical_point
    const mark=cp?plus(plus(stageOrigin,model.mounts[side]),[cp.x,cp.y,cp[zAxis]]):reference(side)
    for(const [axis,value] of Object.entries(map)) if(visibleAxis(axis)){
      const field=axes[axis]
      const origin=field==='x'?mark[0]:field==='y'?mark[1]:field===side?mark[2]:reference(field)[2]
      change[field]=relative ? frame.pose[field]+(value as number) : (value as number)-origin
    }
    move(change,speedOf(c))
    current=undefined
  }

  function transfer(c:AnalysisCommand) {
    const {params:p,result:r}=c
    const ware=wareOf(p.labwareId)
    const old=frame.objects.get(ware.id)!
    const chute=p.newLocation==='wasteChuteLocation' || p.newLocation?.addressableAreaName==='gripperWasteChute'
    const to=chute?{position:addressOrigin('gripperWasteChute'),offDeck:true}:placementFor(layout,ware,p.newLocation,frame.objects,r.offsetId)
    if(p.strategy==='usingGripper') {
      if(old.offDeck||(to.offDeck&&!chute))throw Error(t('缺少夹取位置','Missing gripper location'))
      if(!layout.assembly.extension)throw Error(t('缺少夹爪模型','Missing gripper mesh'))
      park('retract')
      const plan=planGripperTransfer({
        start:frame.pose, source:old.position,destination:chute?minus(to.position,ware.grip):to.position,
        pickup:plus(ware.grip,offset(p.pickUpOffset)), drop:plus(ware.grip,offset(p.dropOffset)),
        widthMm:ware.width,initialJawWidthMm:frame.jawWidthMm,hasHead:linked,
      })
      const release=plan.stages.find(s=>s.phase==='release')?.endMs??plan.duration
      append(plan.duration,(base,ms)=>{
        const v=plan.at(ms)
        const carried:Place={position:v.positionMm,offDeck:false,held:true}
        const next=v.hold==='carried'||(chute && ms<release)?carried:to
        return {pose:v.pose,jawWidthMm:v.jawWidthMm,
          objects:v.hold==='source'?base.objects:placed(base.objects,ware.id,next)}
      })
      current={side:'extension'}
    } else {
      const result=placed(frame.objects,ware.id,to)
      append(300,(_,ms)=>ms<300?{}:{objects:result})
      current=undefined
    }
  }

  // Shuttle and payload share one interval, accounted for by the module track.
  // While visible, the carrier is seated in the module's local coordinates.
  // Its GLB clip adds the shuttle displacement after this projection.
  function shuttle(c:AnalysisCommand) {
    const {params:p}=c
    const store=c.commandType==='flexStacker/store'
    const id=shuttleCarrier(c)
    const ware=wareOf(id)
    if(!layout.modules.has(p.moduleId))throw Error(t('未找到堆栈模块','Missing stacker module'))
    const atShuttle=placementFor(layout,ware,{moduleId:p.moduleId})
    const destination={...atShuttle,offDeck:store}
    const atBoundary=placed(frame.objects,id,destination)
    const start=time
    if(store)time+=p.strategy==='manual'?300:shuttleMs
    set({objects:atBoundary})
    time=start
  }

  function reader(c:AnalysisCommand) {
    const id=c.params.moduleId, slot=layout.modules.get(id)
    if(!slot||!frame.readers.has(id)||!layout.assembly.extension)
      throw Error(t('缺少读板仪或夹爪','Missing reader or gripper'))
    const opening=c.commandType.endsWith('/openLid')
    const dock=opening?model.parts.reader.anchors.lidDock:model.parts.reader.anchors.labwareSeat
    if(Math.hypot(...minus(dock,frame.readers.get(id)!))<1e-6)return
    park('retract')
    const plan=planReaderTransfer(slot,opening,frame.jawWidthMm,linked,frame.pose)
    const origin=model.mounts[slot as keyof typeof model.mounts]
    append(plan.duration,(base,ms)=>{
      const v=plan.at(ms)
      return {pose:v.pose,jawWidthMm:v.jawWidthMm,readers:new Map(base.readers).set(id,minus(v.lidMm,origin))}
    })
    current={side:'extension'}
  }

  function pickup(c:AnalysisCommand) {
    const side=sideOf(c), p=c.params
    const n=nozzles[side]
    const rack=wareOf(p.labwareId)
    const {group,seat}=displayTips(rack,side,n,p.wellName)
    const center=plus(frame.objects.get(rack.id)!.position,seat)
    target(c,side,center)
    const seatPose={...frame.pose}
    const fitted={...seatPose,[side]:seatPose[side]-n.overlap}
    if(linked)fitted.right=fitted.left
    const path=leg(seatPose,fitted,linked)!
    append(path.duration,(base,ms)=>{
      const pose=path.at(ms)
      return {pose,ejector:{...base.ejector,[side]:Math.max(0,n.rise+fitted[side]-pose[side])}}
    })
    append(70,()=>({}))
    set({tips:{...frame.tips,[side]:group},missing:updateVacancies(frame.missing,rack.id,group.matches.map(m=>m.index),true)})
    move({[side]:0})
    current=undefined
  }

  function drop(c:AnalysisCommand) {
    const side=sideOf(c)
    const n=nozzles[side],group=frame.tips[side]
    const p=c.params, rack=layout.wares.get(p.labwareId)
    if(!group)throw Error(t('缺少已挂载的吸头','Missing mounted tip geometry'))
    if(rack && rack.definition.parameters?.isTiprack) {
      const {group:returned,seat}=displayTips(rack,side,n,p.wellName)
      const center=plus(frame.objects.get(rack.id)!.position,seat)
      target(c,side,minus(center,[0,0,group.length+n.overlap]))
      const tipless={...frame.tips}
      delete tipless[side]
      set({tips:tipless,missing:updateVacancies(frame.missing,rack.id,returned.matches.map(m=>m.index),false)})
      const path=leg(frame.pose,{...frame.pose,[side]:frame.pose[side]+n.overlap,
        ...(linked?{right:frame.pose[side]+n.overlap}:{})},linked)!
      append(path.duration,(base,ms)=>{
        const pose=path.at(ms)
        return {pose,ejector:{...base.ejector,[side]:Math.max(0,n.rise+base.pose[side]-pose[side])}}
      })
    } else {
      if(c.commandType==='dropTip')target(c,side,xyz(c.result.position))
      const depth=group.length+n.overlap
      const duration=Math.sqrt(2*depth/9810)*1000
      append(duration,(base,ms)=>{
        const fall=depth*(ms/duration)**2
        return {tips:{...base.tips,[side]:{...group,fall}},ejector:{...base.ejector,[side]:Math.max(0,n.rise-fall)}}
      })
      const tipless={...frame.tips}
      delete tipless[side]
      set({tips:tipless})
    }
    // The homeAfter flag refers to the hidden plunger. Keep the current mount
    // in view until the next segment requests a lift or switches tools.
    current={side}
  }

  function compile(c:AnalysisCommand) {
    const {commandType:type,params:p,result:r}=c
    if (positions.has(type))translate(c)
    else if(type==='home'){
      // Conditional home does not record a branch outcome. For a continuous
      // display with known axis positions, keep the existing pose.
      if (p.skipIfMountPositionOk) return true
      park('home',p.axes)
      if(p.axes?.includes('extensionJaw') && layout.assembly.extension)jaw(open)
    } else if(type==='retractAxis')park('retract',[p.axis])
    else if(type==='robot/moveAxesTo'||type==='robot/moveAxesRelative')byAxis(c)
    else if(type==='robot/openGripperJaw'||type==='robot/closeGripperJaw')
      jaw(type==='robot/openGripperJaw'?open:closed)
    else if(type==='moveLabware')transfer(c)
    else if(type==='flexStacker/retrieve'||type==='flexStacker/store')shuttle(c)
    else if(type==='thermocycler/openLid'||type==='thermocycler/closeLid')park('home')
    else if(type==='absorbanceReader/openLid'||type==='absorbanceReader/closeLid')reader(c)
    else if(type==='configureNozzleLayout'){
      const side=sideOf(c)
      nozzles[side]=toolGeometry(layout,side,p.configurationParams)
      current=undefined
    } else if(type==='pickUpTip')pickup(c)
    else if(type==='dropTip'||type==='dropTipInPlace'||type==='unsafe/dropTipInPlace')drop(c)
    else if(type==='setTipState'){
      wareOf(p.labwareId)
      set({missing:updateVacancies(frame.missing,p.labwareId,p.wellNames.map(rackIndex),p.tipWellState==='empty')})
    } else if(type==='reloadLabware'){
      refreshPlacement(p.labwareId,r.offsetId)
    } else if (r.pipetteRetracted && [
      'heaterShaker/openLabwareLatch', 'heaterShaker/closeLabwareLatch',
      'heaterShaker/setAndWaitForShakeSpeed', 'heaterShaker/setShakeSpeed',
    ].includes(type)) park('retract')
    else return false
    return true
  }

  function decode(c:AnalysisCommand,start:number) {
    const previous=frame
    const count=keys.length
    const previousTool=current
    time=start
    try {
      introduce(c.index ?? ordinal)
      ordinal++
      return compile(c)?time-start:undefined
    } catch (error) {
      // A failed cue must not move a mesh, even if its approach was already sampled.
      keys.length=count
      frame=previous
      current=previousTool
      throw error
    }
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
    return key.at(Math.min(ms-key.start,key.duration))
  }
  return {decode,sample}
}
