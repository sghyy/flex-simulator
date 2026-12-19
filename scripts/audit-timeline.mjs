// Offline timeline checks. Expected states come from recorded IDs, literal
// fields and the display contract, never from a previous run of the player.
import { createHash } from 'node:crypto'
import { PlaybackClock } from '../src/flex/playback/clock.ts'
import { makeRecording } from '../src/flex/playback/timeline.ts'
import anchors from '../data/kinematics/anchors.json' with { type: 'json' }
import fit from '../data/visual/tip-fit.json' with { type: 'json' }

// Reconstruct the displayed endpoint in the file's coordinate frame.
// The player takes extrema of a filtered set. This check uses only the
// labels at opposite corners, the source record and the registration data.
const addressed = new Set(['moveToAddressableArea','moveToAddressableAreaForDropTip'])
const located = new Set([...addressed,'moveToWell','moveToCoordinates','moveRelative',
  'aspirate','dispense','touchTip','liquidProbe','tryLiquidProbe','blowout',
  'aspirateWhileTracking','dispenseWhileTracking'])
function corners(config,sites,mode) {
  const first=config?.primaryNozzle??'A1'
  const last=sites.H12?'H12':sites.H1?'H1':'A1'
  if(mode==='primary')return [first,first]
  const style=mode==='whole'?'ALL':config?.style??'ALL'
  switch(style) {
    case 'ALL': return ['A1',last]
    case 'SINGLE': return [first,first]
    case 'QUADRANT': return [config.backLeftNozzle,config.frontRightNozzle]
    case 'PARTIAL_COLUMN': return [first,config.end??'H1']
    case 'ROW': return [first[0]+'1',first[0]+last.slice(1)]
    case 'COLUMN': return ['A'+first.slice(1),last[0]+first.slice(1)]
    default: throw Error('未登记的参考面')
  }
}

const delta = 0.001 // milliseconds around an instantaneous boundary
const absTolerance = 1e-6
const count = (table,key) => { table[key]=(table[key]??0)+1 }
const contains = (set,value) => Object.hasOwn(set,value)
const hash = data => createHash('sha256').update(data).digest('hex')
const encode = obj => JSON.stringify(obj, (_,value) => {
  if (value instanceof Map) return [...value]
  if (value instanceof Set) return [...value]
  if (typeof value==='number' && !Number.isFinite(value)) throw Error('回放状态出现非有限数值')
  return value
})

// Large recordings reference the same immutable inventory from many frames.
// The cache is local to ONE pass so a later change cannot inherit its digest.
function sampler(movie) {
  const inventoryDigest=new WeakMap()
  return ms => {
    const {inventory,...frame}=movie.motion.sample(ms)
    if (inventory && !inventoryDigest.has(inventory))
      inventoryDigest.set(inventory,hash(encode(inventory)))
    return hash(encode([frame, inventoryDigest.get(inventory), movie.modules.sample(ms)]))
  }
}
function shuffled(times) {
  const result=times.slice()
  let seed=1300
  for(let i=result.length-1;i>0;i--){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    const j=seed%(i+1)
    ;[result[i],result[j]]=[result[j],result[i]]
  }
  return result
}

const names = {
  'thermocycler/openLid':1, 'thermocycler/closeLid':0,
  'heaterShaker/openLabwareLatch':1, 'heaterShaker/closeLabwareLatch':0,
}
const displays = {
  'temperatureModule/setTargetTemperature':'targetTemperature',
  'heaterShaker/setTargetTemperature':'targetTemperature',
  'thermocycler/setTargetBlockTemperature':'targetTemperature',
  'thermocycler/setTargetLidTemperature':'lidTarget',
  'temperatureModule/deactivate':'targetTemperature',
  'thermocycler/deactivateBlock':'targetTemperature',
  'thermocycler/deactivateLid':'lidTarget',
  'heaterShaker/deactivateHeater':'targetTemperature',
}

// Inspect both tools and every rack at an ownership boundary. A repeated
// sample of the same wrong frame would not reveal duplicate or lost IDs.
export function ownership(frame) {
  const ledger=new Map()
  const claim=(entity,location)=>{
    if(!entity?.id || ledger.has(entity.id)) throw Error('缺失或重复的实体 ID '+entity?.id)
    ledger.set(entity.id,location)
  }
  for(const [key,rack] of frame.inventory){
    const missing=frame.missing.get(key)
    let holes=0
    for(const [index,entity] of rack.entries()){
      if(!entity)holes++
      if(Boolean(missing?.has(index))!==!entity)throw Error('空位与实体状态不符 '+key+' / '+index)
      if(entity)claim(entity,JSON.stringify([key,index,entity.state]))
    }
    if(holes!==(missing?.size??0))throw Error('空位计数不符 '+key)
  }
  for(const [side,group] of Object.entries(frame.tips)){
    for(const match of group.matches){
      if(match.appearance==='ghost'){
        if(match.entity)throw Error('虚影占用了实体 ID')
      }else claim(match.entity,side+' / '+match.name)
    }
  }
  return ledger
}

export function inspectTimeline(data, spec={}, movie=makeRecording(data)) {
  const commands=[data,data.data,data.analysis].find(row=>Array.isArray(row?.commands)).commands
  const {cues,motion,modules,duration}=movie
  const stats={steps:commands.length,played:0,checks:0,commands:{},verified:{},timing:{},differences:{},
    carries:[],parentEdges:0,children:0,lights:0,moduleStates:0,pauses:0,frames:0,rewinds:0,
    inventoryEdges:0,identities:0,ghosts:0,extras:0,conflicts:0,retired:0,returned:0,
    endpoints:0,maxPositionErrorMm:0,differenceEvents:[],unknownGrip:[]}
  let step=0
  function check(ok,field,expected,actual) {
    stats.checks++
    if(!ok) throw Error('#'+step+' · '+field+' · 预期 '+encode(expected)+'，实际 '+encode(actual))
  }
  function same(actual,expected,field) {
    check(actual===expected,field,expected,actual)
  }
  function point(actual,expected,field) {
    const err=actual?Math.hypot(...expected.map((v,i)=>v-actual[i])):Infinity
    check(err<=absTolerance,field,expected,actual)
    stats.maxPositionErrorMm=Math.max(stats.maxPositionErrorMm,err)
  }
  same(commands.length,spec.steps??commands.length,'记录总数')
  same(movie.count,commands.length,'输入条目数')
  same(cues.length,spec.stop?.step??commands.length,'首次停止位置或完整长度')
  const times=new Set([0,duration])
  function around(t) {
    times.add(Math.max(0,t-delta))
    times.add(t)
    times.add(Math.min(duration,t+delta))
  }
  const clock=new PlaybackClock(movie)
  const readers=new Map(),timers=new Map()
  const configurations=new Map(),lengths=new Map()
  let end=0

  for(const [i,cue] of cues.entries()){
    step=i+1
    const raw=commands[i], type=raw.commandType
    const p=raw.params??{}, r=raw.result??{}, id=p.moduleId
    const {start,events,segments}=cue
    same(cue.command.id,String(raw.id??i),'记录 ID')
    same(cue.command.index,i,'原始序号')
    same(cue.command.commandType,type,'记录类型')
    same(start,end,'时间轴衔接')
    if(step===spec.stop?.step){
      same(type,spec.stop.type,'停止类型')
      check(cue.issue?.includes('#'+step+' · '+type+' · '),'停止说明',type,cue.issue)
      same(cue.end,start,'停止时刻')
      same(events.length+segments.length,0,'失败片段泄漏')
      const prefix=makeRecording({...data,commands:commands.slice(0,i)})
      same(sampler(movie)(duration),sampler(prefix)(prefix.duration),'失败后状态回滚')
      stats.stop={step,type,reason:cue.issue}
      break
    }
    if(cue.issue)throw Error(cue.issue)
    end=cue.end
    check(Number.isFinite(end)&&end>start,'时间区间','有限且正向',[start,end])
    count(stats.commands,type)
    count(stats.timing,cue.timing)
    stats.played++
    around(start)
    times.add((start+end)/2)
    for(const e of events){
      check(e.at>=start && e.at<=end,'事件范围',[start,end],e.at)
      around(e.at)
      for(const d of e.differences??[]) {
        count(stats.differences,d.code)
        stats.differenceEvents.push({step,at:e.at,phase:e.kind,code:d.code,evidence:d.evidence,subject:d.subject})
      }
    }
    for(const part of segments){
      check(part.start>=start && part.end<=end && part.start<=part.end,'分段范围',[start,end],[part.start,part.end])
      times.add((part.start+part.end)/2)
    }
    const manual=type==='pause'||type==='waitForResume'
    same(cue.pause,manual,'等待属性')
    if(manual && start>0){
      clock.seek(start-delta)
      clock.play()
      clock.tick(0)
      clock.tick(duration+1)
      same(clock.time,start,'跨帧等待')
      same(clock.playing,false,'等待停表')
      stats.pauses++
    }
    const current=modules.sample(end-delta)
    const pose=current.modules.get(id)
    let verified=true
    if(type==='configureNozzleLayout'){
      configurations.set(p.pipetteId,p.configurationParams)
      verified=false // observable only when a later pose uses this layout
    }else if(located.has(type) && r.position){
      const side=movie.layout.pipettes.get(p.pipetteId)
      const sites=anchors.parts[movie.layout.assembly[side].part].anchors
      const mode=!addressed.has(type)?'primary':
        type==='moveToAddressableAreaForDropTip' && p.ignoreTipConfiguration===false?'layout':'whole'
      const [a,b]=corners(configurations.get(p.pipetteId),sites,mode)
      const {gantry,carriage}=anchors.mounts
      const {pose}=motion.sample(end)
      const actual=[pose.x,pose.y,pose[side]].map((v,k)=>
        v+gantry[k]+carriage[k]+anchors.mounts[side][k]+(sites[a][k]+sites[b][k])/2)
      actual[2]-=lengths.get(side)??0
      point(actual,[r.position.x,r.position.y,r.position.z],'场景参考点与记录终点')
      stats.endpoints++
    }else if(type==='pickUpTip'||['dropTip','dropTipInPlace','unsafe/dropTipInPlace'].includes(type)){
      const entering=type==='pickUpTip'
      const side=movie.layout.pipettes.get(p.pipetteId)
      const edges=events.filter(e=>entering?e.kind==='attach':['detach','release'].includes(e.kind))
      same(edges.length,1,'工具挂载事件数')
      const [{at}]=edges
      const before=motion.sample(at-delta), after=motion.sample(at)
      same(Boolean(before.tips[side]),!entering,'边界前持有')
      same(Boolean(after.tips[side]),entering,'边界时持有')
      same(Boolean(motion.sample(at+delta).tips[side]),entering,'边界后持有')
      const held=(entering?after:before).tips[side]
      if (entering) {
        same(held.rack,p.labwareId,'来源架 ID')
        const rack=movie.layout.wares.get(p.labwareId).part
        const instrument=anchors.parts[movie.layout.assembly[side].part]
        lengths.set(side,fit.tips[rack].lengthMm-fit.pipettes[instrument.id].visualTipOverlapMm)
      } else lengths.delete(side)
      same(after.tipReference[side],lengths.get(side),'转挂后显示长度')
      const previous=ownership(before), next=ownership(after)
      const moving=new Set(held.matches.flatMap(m=>m.entity?[m.entity.id]:[]))
      for (const [id,location] of previous) {
        if (!moving.has(id) && next.get(id)!==location) throw Error('#'+step+' · 无关实体被移动或丢失 '+id)
      }
      same([...next.keys()].every(id=>previous.has(id)),true,'不得新增实体')
      const slots=before.inventory.get(held.rack)
      const seen=new Set()
      const codes=[]
      for(const match of held.matches){
        if (!match.entity) {
          same(match.appearance,'ghost','无来源时仅可有虚影')
          same(match.active,true,'虚影只能对应启用位置')
          if(entering){
            same(Boolean(slots?.[match.index]),false,'虚影不能有来源实体')
            codes.push(match.index<0?'tip-outside':'tip-empty')
            stats.ghosts++
          }
          continue
        }
        same(seen.has(match.entity.id),false,'实体重复')
        seen.add(match.entity.id)
        if (entering) {
          same(match.appearance,match.active?'normal':'extra','取出标记')
          if(!match.active){
            codes.push('tip-extra')
            stats.extras++
          }
          same(slots?.[match.index]?.id,match.entity.id,'来源身份')
          same(after.inventory.get(held.rack)?.[match.index],null,'来源空位')
          stats.identities++
        }else if(match.appearance==='conflict'){
          same(next.has(match.entity.id),false,'冲突实体退场')
          stats.conflicts++
        }
      }
      if(entering) same(encode((edges[0].differences??[]).map(d=>d.code).sort()),encode(codes.sort()),'取出差异标记')
      if(!entering && edges[0].kind==='release'){
        const occupied=before.inventory.get(p.labwareId)
        for(const [index,entity] of after.inventory.get(p.labwareId).entries()){
          if(occupied[index])same(entity?.id,occupied[index].id,'归还不得覆盖原件')
          else if(entity){
            same(seen.delete(entity.id),true,'归还实体有唯一来源')
            same(entity.state,'used','归还实体状态')
            stats.returned++
          }
        }
        same(seen.size,edges[0].differences?.filter(d=>d.code.startsWith('return-')).length??0,'退场差异数')
        same(seen.size,held.matches.filter(m=>m.appearance==='conflict').length,'退场冲突标记')
      }
      if(!entering){
        for(const id of seen) same(next.has(id),false,'实体退场后不得留存')
        stats.retired+=seen.size
      }
      stats.inventoryEdges++
    }else if(type==='loadLabware'||type==='loadLid'||type==='reloadLabware'){
      const key=r.labwareId??p.labwareId
      const frame=motion.sample(start)
      const item=frame.objects.get(key)
      same(Boolean(item),true,'载入实体 ID')
      const parent=p.location?.moduleId??p.location?.labwareId
      if(parent)same(item.parentId,parent,'载入父级')
      if(r.definition?.parameters?.isTiprack && type!=='reloadLabware'){
        const slots=frame.inventory.get(key)
        same(slots?.length,96,'初始库存容量')
        same(slots.every(entity=>entity?.state==='clean'),true,'初始库存满载')
        ownership(frame)
      }
    }else if(type==='loadLidStack'){
      const objects=motion.sample(start).objects
      let parent=r.stackLabwareId??p.stackLabwareId
      for(const key of r.labwareIds){
        same(objects.has(key),true,'盖体出场')
        if(parent)same(objects.get(key).parentId,parent,'盖体层级')
        parent=key
      }
    }else if(type==='loadPipette'){
      const key=r.pipetteId??p.pipetteId
      same(movie.layout.pipettes.get(key),p.mount,'工具安装位')
    }else if(type==='loadModule'){
      const moduleId=r.moduleId??p.moduleId
      same(current.modules.has(moduleId),true,'模块注册')
      stats.moduleStates++
    }else if(type==='setRailLights'){
      same(modules.sample(start).railLights,p.on,'灯光开始')
      same(current.railLights,p.on,'灯光保持')
      stats.lights++
    }else if(type==='setStatusBar'){
      const expected={confirm:'success',disco:'paused'}[p.animation]??p.animation
      same(modules.sample(start).statusBar,expected,'灯带状态')
      stats.lights++
    }else if(contains(names,type)){
      // The preceding module can be finishing a transition at this boundary.
      const before=modules.sample(start).modules
      const after=modules.sample(end).modules
      same(after.get(id)?.opening,names[type],'关节完成')
      for(const [other,state] of before) if(other!==id)
        same(after.get(other)?.opening,state.opening,'相邻模块不可联动')
      stats.moduleStates++
    }else if(contains(displays,type)){
      const expected=type.includes('/deactivate')?null:
        (r.targetBlockTemperature??r.targetLidTemperature??r.targetTemperature??p.celsius)
      same(pose?.[displays[type]],expected,'已记录目标状态')
      stats.moduleStates++
    }else if(['heaterShaker/deactivateShaker','heaterShaker/setShakeSpeed','heaterShaker/setAndWaitForShakeSpeed'].includes(type)){
      // A stop interpolates until its last timestamp. A following command can
      // immediately replace the value at that same instant.
      const stopped=type.endsWith('deactivateShaker')
      const state=stopped?modules.sample(end).modules.get(id):pose
      same(state?.rpm,stopped?0:p.rpm,'转动状态')
      stats.moduleStates++
    }else if(/^absorbanceReader\/(open|close)Lid$/.test(type)){
      const open=type.endsWith('openLid')
      const changed=(readers.get(id)??false)!==open
      readers.set(id,open)
      same(modules.sample(end).modules.get(id)?.readerOpen,open,'盖体状态')
      const target=anchors.parts.reader.anchors[open?'lidDock':'labwareSeat']
      point(motion.sample(end).readers.get(id),target,'盖体终点')
      same(events.filter(e=>e.kind==='attach').length,Number(changed),'盖体转挂次数')
      same(events.filter(e=>e.kind==='release').length,Number(changed),'盖体释放次数')
      if(changed)stats.carries.push(step)
      stats.moduleStates++
    }else if(['flexStacker/store','flexStacker/retrieve'].includes(type)){
      const store=type.endsWith('/store')
      const object=store?(r.adapterLabwareId??r.primaryLabwareId):(r.adapterId??r.labwareId)
      const atEnd=motion.sample(end).objects.get(object)
      same(atEnd?.offDeck,store,'载具显隐')
      same(atEnd?.parentId,id,'载具归属')
      if(!store||p.strategy!=='manual'){
        same(modules.sample(end).modules.get(id)?.shuttle,store?0:1,'滑台终点')
      }
      stats.moduleStates++
    }else if(type==='moveLabware'){
      const object=p.labwareId
      const lift=p.strategy==='usingGripper'
      const attach=events.filter(e=>e.kind==='attach'),release=events.filter(e=>e.kind==='release')
      same(attach.length,Number(lift),'转挂事件数')
      same(release.length,1,'放置事件数')
      if(lift){
        stats.carries.push(step)
        const ware=movie.layout.wares.get(object)
        if(!ware?.profile || !['origin','bottom'].includes(ware.gripHeightSource))
          stats.unknownGrip.push({step,object})
        check(attach[0].at<release[0].at,'转挂顺序','先持有后释放',[attach[0].at,release[0].at])
        for (const e of [attach[0],release[0]]){
          const held=e.kind==='attach'
          for(const offset of [-delta,0,delta]){
            const tree=movie.instances(e.at+offset)
            same(tree.getParent(object)==='extension',offset<0?!held:held,'转挂边界 '+e.kind+' '+offset)
          }
          stats.parentEdges++
        }
        const before=movie.instances(attach[0].at-delta)
        const mid=movie.instances((attach[0].at+release[0].at)/2)
        for (const child of before.getChildren(object)) {
          same(mid.getParent(child),object,'子件 ID 及挂载')
          point(mid.getLocalPose(child),before.getLocalPose(child),'子件相对位置')
          stats.children++
        }
      }
      const destination=p.newLocation
      const item=motion.sample(release[0].at).objects.get(object)
      const area=destination.slotName??destination.addressableAreaName??destination
      if(destination.labwareId||destination.moduleId)
        same(item?.parentId,destination.labwareId??destination.moduleId,'记录目标父级')
      else if(['offDeck','gripperWasteChute','wasteChuteLocation'].includes(area))
        same(item?.offDeck,true,'移出场景')
      else if(/^[A-D][1-4]$/.test(area))
        same(item?.slot?.replace(/\++$/,''),area,'记录目标区域')
      else verified=false
    }else if(type==='waitForDuration'||type==='waitForTasks'||type==='createTimer'){
      if(type==='createTimer')timers.set(r.task_id,start+1000*(r.time??p.time))
      const until=type==='waitForDuration'?start+1000*p.seconds:
        type==='createTimer'?start:Math.max(start,...(p.task_ids??[]).map(key=>timers.get(key)??start))
      const expected=Math.max(start+40,until)
      check(Math.abs(end-expected)<=1e-6,'等待结束时间',expected,end)
    }else if(!manual)verified=false
    if (verified) count(stats.verified,type)
  }
  same(end,duration,'总时长')
  if(spec.carrySteps) same(encode(stats.carries),encode(spec.carrySteps),'历史搬运步骤')
  if(spec.expectedDifferences) {
    const actual=stats.differenceEvents.map(d=>[d.step,d.code])
    const expected=spec.expectedDifferences
    for(let i=0;i<Math.max(actual.length,expected.length);i++){
      step=actual[i]?.[0]??expected[i][0]
      same(encode(actual[i]),encode(expected[i]),'差异事件与步骤')
    }
  }
  for(const expected of spec.objects??[]){
    step=expected.step
    const instances=movie.instances(cues[step-1].start)
    same(instances.getParent(expected.id),expected.parent,'独立预期父级')
    point(instances.getWorldPose(expected.id),expected.position,'独立预期位置')
  }
  const ordered=[...times].sort((a,b)=>a-b)
  const pass=sampler(movie), baseline=new Map(ordered.map(t=>[t,pass(t)]))
  stats.frames=ordered.length
  for (const order of [ordered.slice().reverse(),shuffled(ordered)]) {
    const repeat=sampler(movie)
    for (const t of order) {
      clock.seek(t)
      step=clock.index+1
      same(clock.time,t,'绝对定位')
      same(repeat(clock.time),baseline.get(t),'乱序采样 '+t+' ms')
      stats.rewinds++
    }
  }
  const stopAt=cues.find(c=>c.pause&&c.start>0)?.start??duration
  clock.pause()
  for(const rate of [0.5,4]){
    clock.seek(0)
    clock.setSpeed(rate)
    clock.play()
    clock.tick(0)
    clock.tick(stopAt/(2*rate))
    same(clock.time,stopAt/2,'倍速定位')
    clock.pause()
    clock.tick(duration*4+1)
    same(clock.time,stopAt/2,'暂停保持')
  }
  return stats
}
