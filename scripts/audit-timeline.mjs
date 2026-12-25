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
const wells = new Set(['moveToWell',
  'aspirate','dispense','pressureDispense','touchTip','liquidProbe','tryLiquidProbe','blowout',
  'aspirateWhileTracking','dispenseWhileTracking'])
const located = new Set([...addressed,...wells,'moveToCoordinates','moveRelative'])
const resets = new Set(['configureNozzleLayout','retractAxis','pickUpTip','dropTip',
  'dropTipInPlace','unsafe/dropTipInPlace','moveLabware','robot/moveTo','robot/moveAxesTo',
  'robot/moveAxesRelative','thermocycler/openLid','thermocycler/closeLid',
  'absorbanceReader/openLid','absorbanceReader/closeLid','unsafe/flexStacker/manualRetrieve'])

// 10.1.0 state/labware.py and state/motion.py. Freeze the reference from
// the original declaration, independent of the player's resolved objects.
function wellMode(definition) {
  const {parameters,ordering}=definition
  if(!Array.isArray(parameters?.quirks) || !parameters.quirks.includes('centerMultichannelOnWells'))return 'primary'
  const n=Object.keys(definition.wells??{}).length
  if(n===1 || n>=96)return 'xy'
  if(n>1 && Array.isArray(ordering) && ordering.length){
    if(ordering.every(column=>Array.isArray(column) && column.length===1))return 'y'
    if(ordering.length===1)return 'x'
  }
  return 'primary'
}

function referenceMode(type,p,modes,previous,position) {
  // The saved virtual result is the last recorded point plus the delta.
  // Only carry a non-primary reference across a corroborated displacement.
  if(type==='moveRelative' && previous && previous.id===p.pipetteId && Number.isFinite(p.distance)){
    const axes=['x','y','z']
    if(axes.includes(p.axis) && axes.every(k=>
      Math.abs(position[k]-previous.position[k]-(k===p.axis?p.distance:0))<absTolerance))
      return previous.mode
  }
  if(wells.has(type))return modes.get(p.labwareId)??'primary'
  if(!addressed.has(type))return 'primary'
  return type==='moveToAddressableAreaForDropTip' && p.ignoreTipConfiguration===false?'layout':'whole'
}

function corners(config,sites,mode) {
  const first=config?.primaryNozzle??'A1'
  const last=sites.H12?'H12':sites.H1?'H1':'A1'
  if(mode==='primary')return [first,first]
  const style=mode==='whole'?'ALL':config?.style??'ALL'
  switch(style) {
    case 'ALL': return ['A1',last]
    case 'SINGLE': return [first,first]
    case 'QUADRANT': return [config.backLeftNozzle,config.frontRightNozzle]
    case 'PARTIAL_COLUMN': return [first,config.end??'H1'].sort()
    case 'ROW': return [first[0]+'1',first[0]+last.slice(1)]
    case 'COLUMN': return ['A'+first.slice(1),last[0]+first.slice(1)]
    default: throw Error('未登记的参考面')
  }
}

// nozzle_manager.py: single-axis centres use the back edge or left edge
// of the active rectangle even if the primary label is at the other end.
function referencePair(config,sites,mode) {
  const [a,b]=corners(config,sites,mode)
  if(mode==='x')return [a,a[0]+b.slice(1)]
  if(mode==='y')return [a,b[0]+a.slice(1)]
  return [a,b]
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
  const plateDigest=new WeakMap()
  const objectDigest=new WeakMap()
  const definitionDigest=new WeakMap()
  // Each compile allocates new scene UUIDs. Check each against its own
  // registration, then compare the stable source identity across compiles.
  const ids=new Map()
  for(const [id,ware] of movie.layout.wares){
    if(ids.has(ware.instance))throw Error('Duplicate runtime instance')
    ids.set(ware.instance,id)
  }
  function objectState(objects){
    if(!objectDigest.has(objects)){
      const rows=Array.from(objects,([id,{instance,definition,...state}])=>{
        // Initial catalogue entries include a UUID, later Placement values
        // carry only their stable map key, position and parent.
        if(!movie.layout.wares.has(id)||instance!==undefined&&ids.get(instance)!==id)
          throw Error('Mismatched runtime instance '+id)
        if(definition&&!definitionDigest.has(definition))definitionDigest.set(definition,hash(encode(definition)))
        return [id,instance!==undefined,state,definitionDigest.get(definition)]
      })
      objectDigest.set(objects,hash(encode(rows)))
    }
    return objectDigest.get(objects)
  }
  return ms => {
    const {inventory,objects,...frame}=movie.motion.sample(ms)
    if (inventory && !inventoryDigest.has(inventory))
      inventoryDigest.set(inventory,hash(encode(inventory)))
    const {wells,tips,differences}=movie.liquidAt(ms)
    const plates=Array.from(wells,([id,plate])=>{
      if(!plateDigest.has(plate))plateDigest.set(plate,hash(encode(plate)))
      return [id,plateDigest.get(plate)]
    })
    return hash(encode([frame,objectState(objects),inventoryDigest.get(inventory), movie.modules.sample(ms),plates,tips,differences]))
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

// Independent display contract (ms). These are neither measured durations
// nor estimates of real operations. Deliberately do not import player timing.
const metadataMs = new Map([
  ['comment',1],['createCSV',170],['csvWriteRow',170],
  ['loadLiquidClass',1],
])
const statusLabels = new Set(['configureForVolume','prepareToAspirate','captureImage'])
const strokes = new Map([
  ['aspirate','aspirate'],['dispense','dispense'],['pressureDispense','dispense'],['aspirateInPlace','aspirate'],
  ['dispenseInPlace','dispense'],['airGapInPlace','air'],['blowout','blowout'],
  ['blowOutInPlace','blowout'],['unsafe/blowOutInPlace','blowout'],
  ['aspirateWhileTracking','aspirate'],['dispenseWhileTracking','dispense'],
])
const warnings = new Set(['liquid-shortage','liquid-above','air-submerged'])
const notes = new Set(['probe-illustration','probe-not-detected','liquid-estimate','tracking-estimated',
  'tracking-unresolved','height-estimated','height-unknown'])
const markerMs = new Map([
  ['temperatureModule/waitForTemperature',1500],['heaterShaker/waitForTemperature',1500],
  ['thermocycler/waitForBlockTemperature',1500],['thermocycler/waitForLidTemperature',1500],
  ['absorbanceReader/initialize',600],['absorbanceReader/read',600],
  ['thermocycler/runProfile',1500],['thermocycler/runExtendedProfile',1500],
])

// Match an earlier layout label to its first observable display, in O(n).
// A replacement before that point has no independent observable outcome.
function visibleLayouts(cues) {
  const pending=new Map(), result=new Map()
  for(const cue of cues){
    if(cue.issue) break
    const {commandType,params:{pipetteId}}=cue.command
    if(commandType==='configureNozzleLayout')pending.set(pipetteId,cue)
    if(commandType!=='pickUpTip'||!pending.has(pipetteId))continue
    const at=cue.events.find(e=>e.kind==='attach')?.at
    if(at!==undefined)result.set(pending.get(pipetteId),at)
    pending.delete(pipetteId)
  }
  return result
}

function enabledLabels(config,sites) {
  const [a,b]=corners(config,sites,'layout')
  // The names supply the grid labels independently of model positions.
  const within=(n,a,b)=>n>=Math.min(a,b)&&n<=Math.max(a,b)
  return Object.keys(sites).filter(name=>/^[A-H]\d+$/.test(name) &&
    within(name.charCodeAt(0),a.charCodeAt(0),b.charCodeAt(0)) &&
    within(+name.slice(1),+a.slice(1),+b.slice(1))).sort()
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

export function inspectTimeline(data, spec={}, movie=makeRecording(structuredClone(data))) {
  // Keep original metadata independent from the objects consumed by the player.
  const recording=[data,data.data,data.analysis].find(row=>Array.isArray(row?.commands))
  const {commands}=recording
  const {cues,motion,modules,duration}=movie
  const stats={steps:commands.length,played:0,checks:0,commands:{},verified:{},timing:{},differences:{},
    carries:[],parentEdges:0,children:0,lights:0,moduleStates:0,pauses:0,frames:0,rewinds:0,
    inventoryEdges:0,identities:0,ghosts:0,extras:0,conflicts:0,retired:0,returned:0,
    endpoints:0,references:{},maxPositionErrorMm:0,differenceEvents:[],unknownGrip:[],
    liquidInfo:[],liquidWarnings:[],strokes:0,estimatedStrokes:0,
    evidence:{existing:{},metadata:{},timing:{},display:{},unresolved:{}},unresolved:[]}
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
  const readers=new Map(),timers=new Map(),producers=new Map()
  const configurations=new Map(),lengths=new Map()
  const wellModes=new Map(),stackerModes=new Map()
  const layouts=visibleLayouts(cues)
  let end=0,previousPosition

  for(const [i,cue] of cues.entries()){
    step=i+1
    const raw=commands[i], type=raw.commandType
    const p=raw.params??{}, r=raw.result??{}, id=p.moduleId
    const {start,events,segments}=cue
    const task=r.taskId??r.task_id??p.taskId??p.task_id
    if(task && type!=='waitForTasks')producers.set(task,i)
    same(cue.command.id,String(raw.id??i),'记录 ID')
    same(cue.command.index,i,'原始序号')
    same(cue.command.commandType,type,'记录类型')
    same(start,end,'时间轴衔接')
    if(step===spec.stop?.step){
      same(type,spec.stop.type,'停止类型')
      check(cue.issue?.includes('#'+step+' · '+type+' · '),'停止说明',type,cue.issue)
      same(cue.end,start,'停止时刻')
      same(events.length+segments.length,0,'失败片段泄漏')
      const prefix=makeRecording(structuredClone({...recording,commands:commands.slice(0,i)}))
      same(sampler(movie)(duration),sampler(prefix)(prefix.cues.at(-1).end),'失败后状态回滚')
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
    const diagnosticGroups=new Map()
    for(const e of events){
      check(e.at>=start && e.at<=end,'事件范围',[start,end],e.at)
      around(e.at)
      for(const d of e.differences??[]) {
        count(stats.differences,d.code)
        stats.differenceEvents.push({step,at:e.at,phase:e.kind,code:d.code,evidence:d.evidence,subject:d.subject,
          severity:d.severity,well:d.well,mouth:d.mouth,untilMs:d.untilMs})
        if(e.kind==='diagnostic'){
          const info=notes.has(d.code)
          check(info || warnings.has(d.code),'未登记的回放提示','已知提示代码',d.code)
          same(d.severity,info?'info':'warning','液体提示等级')
          same(d.evidence,'inferred','提示依据')
          if(!diagnosticGroups.has(d.code))diagnosticGroups.set(d.code,new Set())
          const group=diagnosticGroups.get(d.code)
          const id=encode([d.subject,d.well,d.mouth,e.at])
          same(group.has(id),false,'同一时刻提示重复')
          group.add(id)
          if(!info) {
            check(cue.stroke && e.at>=cue.stroke.start && e.at<=cue.stroke.end,'警告在动作区间内',cue.stroke,e.at)
            check(d.well&&d.mouth,'警告对象','孔与通道',[d.well,d.mouth])
            if(d.untilMs!==undefined) {
              check(d.untilMs>e.at && d.untilMs<=cue.stroke.end,'警告截止区间',[e.at,cue.stroke.end],d.untilMs)
              around(d.untilMs)
            }
          }
        }
      }
    }
    for(const code of [...diagnosticGroups.keys()].sort()){
      const items=notes.has(code)?stats.liquidInfo:stats.liquidWarnings
      items.push([step,code,diagnosticGroups.get(code).size])
    }
    for(const part of segments){
      check(part.start>=start && part.end<=end && part.start<=part.end,'分段范围',[start,end],[part.start,part.end])
      times.add((part.start+part.end)/2)
    }
    const manual=type==='pause'||type==='waitForResume'||(type==='moveLabware'&&p.strategy==='manualMoveWithPause')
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
    if(resets.has(type) || (type==='home' && !p.skipIfMountPositionOk) || r.pipetteRetracted ||
       (located.has(type) && !r.position))previousPosition=undefined
    if(type==='loadLabware' && r.definition)wellModes.set(r.labwareId??p.labwareId,wellMode(r.definition))
    // Some objects are first declared as a stored group rather than by ID.
    if(type==='flexStacker/setStoredLabware')stackerModes.set(id,wellMode(r.primaryLabwareDefinition??{}))
    if(stackerModes.has(id)){
      for(const group of r.storedLabware??r.addedLabware??[r]){
        const key=group.primaryLabwareId??group.labwareId
        if(key && !wellModes.has(key))wellModes.set(key,stackerModes.get(id))
      }
    }
    let evidence='existing',reason
    const interval=(kind,ms)=>{
      same(cue.timing,kind,'显示时长类别')
      check(Math.abs(end-start-ms)<=1e-6,'展示时长',ms,end-start)
    }
    const unchanged=()=> {
      const a=motion.sample(start),b=motion.sample(end-delta)
      same(encode(a.pose),encode(b.pose),'状态条目不能移动场景')
      same(a.jawWidthMm,b.jawWidthMm,'状态条目不能移动夹爪')
    }
    // Verify the displayed interval from the immutable input. An approach
    // can precede the stroke but never counts toward its own progress.
    if(strokes.has(type)){
      const v=Number.isFinite(r.volume)&&r.volume>=0?r.volume:p.volume
      const rawMs=Number.isFinite(v)&&v>0&&Number.isFinite(p.flowRate)&&p.flowRate>0?1000*v/p.flowRate:NaN
      const approximate=!Number.isSafeInteger(Math.round(rawMs))
      const ms=approximate?170:rawMs
      const stroke=cue.stroke
      same(cue.timing,'estimated','动作显示类别')
      same(stroke?.estimated,approximate,'估时标记')
      same(stroke.end,end,'动作结束时间')
      check(stroke.start>=start && Math.abs(stroke.start-(end-ms))<=absTolerance,'动作显示起点',end-ms,stroke.start)
      const parts=segments.filter(s=>[strokes.get(type),'trackingDelay','tracking'].includes(s.kind))
      same(parts[0]?.start,stroke.start,'动作分段开始')
      for(let j=1;j<parts.length;j++)same(parts[j].start,parts[j-1].end,'动作分段连续')
      same(parts.at(-1)?.end,end,'动作分段结束')
      around(stroke.start)
      stats.strokes++
      if(approximate)stats.estimatedStrokes++
    }else same(cue.stroke,undefined,'无额外吸排进度')
    if(type==='configureNozzleLayout'){
      configurations.set(p.pipetteId,p.configurationParams)
      interval('state',1)
      unchanged()
      const at=layouts.get(cue)
      if(at!==undefined){
        const side=movie.layout.pipettes.get(p.pipetteId)
        const sites=anchors.parts[movie.layout.assembly[side].part].anchors
        const expected=enabledLabels(p.configurationParams,sites)
        const actual=motion.sample(at).tips[side]?.matches.filter(m=>m.active).map(m=>m.name).sort()
        same(encode(actual),encode(expected),'后续显示启用的锚点')
        evidence='display'
      }else reason='在可观察的挂载之前已被替换或记录结束'
    }else if(type==='loadLiquid'){
      interval('state',1)
      same(encode(cue.command.params),encode(p),'元数据保留')
      same(encode(cue.command.result),encode(r),'元数据结果保留')
      unchanged()
      const plate=movie.liquids.sample(i,1).wells.get(p.labwareId)
      for(const [well,amount] of Object.entries(p.volumeByWell??{})){
        const mix=plate?.get(well)
        same(mix?.estimated,false,'已登记液量来源')
        if(p.liquidId==='EMPTY')same(mix.volume,0,'空孔显示')
        else same(mix.components[p.liquidId],amount,'登记显示量')
      }
      evidence='display'
    }else if(metadataMs.has(type)){
      interval('state',metadataMs.get(type))
      same(encode(cue.command.params),encode(p),'元数据保留')
      same(encode(cue.command.result),encode(r),'元数据结果保留')
      if(type==='comment'){
        const text=String(p.message||'Comment')
        const note=events.find(e=>e.kind==='comment')
        same(note?.at,start,'说明标记时间')
        same(note?.en,text,'说明标记文本')
        same(note?.label,String(p.message||'说明'),'说明标记本地文本')
        const part=segments.find(s=>s.kind==='comment')
        same(part?.start,start,'说明片段开始')
        same(part?.end,end,'说明片段结束')
        same(part?.en,text,'说明片段文本')
      }
      unchanged()
      evidence='metadata'
    }else if(strokes.has(type)&&type.endsWith('InPlace')){
      same(cue.stroke.start,start,'原位动作无接近时间')
      unchanged()
      evidence='timing'
    }else if(statusLabels.has(type)){
      interval('state',cue.preparation==='already-ready'?1:170)
      unchanged()
      evidence='timing'
    }else if(markerMs.has(type)){
      if(cue.wait){
        const rows=p.profileElements??p.profile
        if(Array.isArray(rows)){
          const holds=rows.reduce((total,row)=>total+(row.steps?
            row.repetitions*row.steps.reduce((sum,item)=>sum+item.holdSeconds,0):row.holdSeconds),0)
          check(end-start+absTolerance>=holds*1000,'程序至少包含记录的保持时间',holds*1000,end-start)
        }else if(cue.wait.unknown && !cue.wait.ms)interval('estimated',1500)
        if(cue.wait.unknown)same(cue.cost?.unknown,true,'未知完成时刻必须保留')
      }else interval('estimated',markerMs.get(type))
      same(events.find(e=>e.kind==='module')?.at,start,'模块标记开始')
      same(segments.find(s=>s.kind==='module')?.end,end,'模块标记结束')
      same(Boolean(pose),true,'模块标记所属对象')
      unchanged()
      evidence='timing'
    }else if(type==='home'){
      const before=motion.sample(start).pose, after=motion.sample(end).pose
      const fields={x:'x',y:'y',leftZ:'left',rightZ:'right',extensionZ:'extension'}
      const selected=p.axes?.length?p.axes:Object.keys(fields)
      if(p.skipIfMountPositionOk){
        same(encode(after),encode(before),'无分支依据时保持姿态')
        reason='未记录条件分支的终点'
      }else if(!selected.some(axis=>contains(fields,axis)))reason='没有可见轴'
      else {
        for(const axis of selected)if(contains(fields,axis))same(after[fields[axis]],0,'归位显示终点 '+axis)
        evidence='display'
      }
    }else if(type==='flexStacker/setStoredLabware'){
      interval('estimated',300)
      const n=r.count??p.count
      if(Number.isInteger(n)){
        same(pose?.count,n,'库存计数')
        if(Array.isArray(r.storedLabware))same(r.storedLabware.length,n,'显式库存长度')
        evidence='display'
      }else reason='未提供库存计数'
    }else if(type==='robot/openGripperJaw'||type==='robot/closeGripperJaw'){
      const [min,max]=anchors.parts.grip.joints.jaws.rangeMm
      same(motion.sample(end).jawWidthMm,type==='robot/openGripperJaw'?max:min,'夹爪显示宽度')
      evidence='display'
    }else if(type==='robot/moveTo' && ['left','right'].includes(p.mount) && r.position){
      const side=p.mount
      const marks=anchors.parts[movie.layout.assembly[side]?.part]?.anchors
      const mark=marks?.A1??[0,0,0]
      const {pose}=motion.sample(end)
      const {gantry,carriage}=anchors.mounts
      if(marks?.H1)reason='多锚点工具的当前参考位置未单独核对'
      else{
        const actual=[pose.x,pose.y,pose[side]].map((v,k)=>
          v+gantry[k]+carriage[k]+anchors.mounts[side][k]+mark[k])
        actual[2]-=lengths.get(side)??0
        point(actual,[r.position.x,r.position.y,r.position.z],'挂载点显示终点')
        stats.endpoints++
        evidence='display'
      }
    }else if(type==='robot/moveAxesTo'||type==='robot/moveAxesRelative'){
      const axes=Object.keys(p.axis_map??{})
      if(!axes.length || !axes.every(axis=>axis==='x'||axis==='y') ||
        p.critical_point || movie.layout.assembly.left || !r.position)
        reason='缺少可独立核对的空载平面参考点'
      else{
        const a=motion.sample(start).pose, b=motion.sample(end).pose
        const {gantry,carriage,left}=anchors.mounts
        const actual=axes.map(axis=>{
          const k=axis==='x'?0:1
          return type==='robot/moveAxesRelative'?b[axis]-a[axis]:b[axis]+gantry[k]+carriage[k]+left[k]
        })
        point(actual,axes.map(axis=>r.position[axis]),'空载平面位置或相对位移')
        evidence='display'
      }
    }else if(located.has(type) && r.position){
      const side=movie.layout.pipettes.get(p.pipetteId)
      const sites=anchors.parts[movie.layout.assembly[side].part].anchors
      const mode=referenceMode(type,p,wellModes,previousPosition,r.position)
      previousPosition={id:p.pipetteId,position:r.position,mode}
      const [a,b]=referencePair(configurations.get(p.pipetteId),sites,mode)
      const {gantry,carriage}=anchors.mounts
      const {pose}=motion.sample(end)
      const actual=[pose.x,pose.y,pose[side]].map((v,k)=>
        v+gantry[k]+carriage[k]+anchors.mounts[side][k]+(sites[a][k]+sites[b][k])/2)
      actual[2]-=lengths.get(side)??0
      point(actual,[r.position.x,r.position.y,r.position.z],'场景参考点与记录终点 '+mode+' '+a+'–'+b)
      count(stats.references,mode)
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
      else reason='无固定落点可核查'
    }else if(type==='waitForDuration'||type==='waitForTasks'||type==='createTimer'){
      if(type==='createTimer'){
        same(cue.cost.end,cue.cost.start,'计时器提交不占设备时间')
        timers.set(task,cue.cost.start+1000*(r.time??p.time))
      }else if(type==='waitForDuration'){
        const expected=1000*p.seconds
        check(Math.abs(cue.cost.end-cue.cost.start-expected)<=1e-6,'明确等待时长',expected,cue.cost)
        interval('recorded',expected||1)
      }else{
        const keys=[...new Set(p.task_ids??p.taskIds)]
        const sources=keys.map(key=>producers.get(key)).filter(i=>i!==undefined)
        same(encode(cue.wait?.producers),encode(sources),'任务生产者')
        if(keys.every(key=>timers.has(key))){
          const expected=keys.reduce((at,key)=>Math.max(at,timers.get(key)),cue.cost.start)
          check(Math.abs(cue.cost.end-expected)<=1e-6,'计时器完成时间',expected,cue.cost.end)
          const prev=cues[i-1]
          const marker=prev?.command.commandType==='createTimer' && sources.includes(i-1)?prev.end-prev.start:0
          const visual=expected-cue.cost.start-marker
          check(Math.abs(end-start-(visual>0?visual:1))<=1e-6,'等待结束时间',expected,cue.cost)
        }else{
          for(const key of keys)if(!producers.has(key))
            check(cue.wait.unresolved.includes(key),'缺失任务不应静默完成',key,cue.wait)
          if(cue.wait.unknown)same(cue.cost.unknown,true,'未决任务保留未知时长')
          reason='模块或缺失任务无独立完成时间'
        }
      }
    }else if(!manual)reason='未设置独立专项断言'
    if(reason){
      stats.unresolved.push({step,type,reason})
      evidence='unresolved'
    }else count(stats.verified,type)
    count(stats.evidence[evidence],type)
  }
  if(movie.finish){
    same(movie.finish.start,end,'收尾起点')
    same(movie.finish.end,duration,'收尾终点')
    check(!stats.stop,'失败后不能归位',false,stats.stop)
    for(const [axis,value] of Object.entries(motion.sample(duration).pose))same(value,0,'末帧归位 '+axis)
    around(end)
    times.add((end+duration)/2)
  }else same(end,duration,'总时长')
  if(spec.carrySteps) same(encode(stats.carries),encode(spec.carrySteps),'历史搬运步骤')
  if(spec.expectedUnresolved){
    const actual=stats.unresolved.map(item=>item.step)
    same(encode(actual),encode(spec.expectedUnresolved),'缺少独立证据的步骤')
  }
  function verifyList(actual,expected,label){
    for(let i=0;i<Math.max(actual.length,expected.length);i++){
      step=actual[i]?.[0]??expected[i][0]
      same(encode(actual[i]),encode(expected[i]),label)
    }
  }
  if(spec.expectedDifferences){
    const actual=stats.differenceEvents.filter(d=>d.phase!=='diagnostic').map(d=>[d.step,d.code])
    verifyList(actual,spec.expectedDifferences,'差异事件与步骤')
  }
  if(spec.expectedLiquidInfo||spec.expectedDifferences)
    verifyList(stats.liquidInfo,spec.expectedLiquidInfo??[],'液体信息、步骤和数量')
  if(spec.expectedLiquidWarnings||spec.expectedDifferences)
    verifyList(stats.liquidWarnings,spec.expectedLiquidWarnings??[],'液体警告、步骤和数量')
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
