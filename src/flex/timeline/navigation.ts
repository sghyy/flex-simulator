import { commandMessage, commandTerms } from '../playback/semantics.ts'
import type { Cue } from '../playback/cue.ts'
import { routeOf } from '../playback/catalogue.ts'
import type { Difference } from './clip.ts'

/** Navigation is a read-only index over the completed recording, never a second clock. */
export type Lane = 'commands' | 'segments' | 'events' | 'differences'
export type Entry = {
  lane: Lane
  source: number
  at: number
  end: number
  kind: string
  label: string
  en: string
  priority: 'normal' | 'pause' | 'difference' | 'error'
  differences?: readonly Difference[]
  detail?: Difference
}
export type Marker = {
  fraction: number
  priority: Entry['priority']
  entries: Entry[]
  action?: Entry
}
const precedence = {normal:0, pause:1, difference:2, error:3}

function categoryFor(d:Difference) {
  if (/^(tip|return)-/.test(d.code)) return 'tips'
  if (d.code.startsWith('carry.')) return 'gripper'
  if (/^(liquid|probe|air|stroke|tracking|height)[.-]/.test(d.code)) return 'liquid'
  return 'other'
}
export type Category = ReturnType<typeof categoryFor> | 'all'

const names: Record<string,string> = {
  loadLidStack:'定位叠盖', configureNozzleLayout:'调整通道布局', setTipState:'更新枪头状态',
  moveToAddressableArea:'移至指定区域',moveToAddressableAreaForDropTip:'移至退枪头区域',
  'unsafe/dropTipInPlace':'原位退枪头',identifyModule:'识别模块',loadLiquidClass:'登记液体类型',
  'heaterShaker/setShakeSpeed':'调整振荡速度', 'heaterShaker/deactivateHeater':'停止加热',
  'absorbanceReader/initialize':'初始化读板仪','absorbanceReader/read':'读板',
  'flexStacker/setStoredLabware':'登记堆栈耗材','flexStacker/fill':'填充堆栈','flexStacker/empty':'清空堆栈',
  'thermocycler/setTargetBlockTemperature':'调整模块温度','thermocycler/setTargetLidTemperature':'调整热盖温度',
  'thermocycler/waitForBlockTemperature':'等待模块达到目标温度','thermocycler/waitForLidTemperature':'等待热盖达到目标温度',
  'thermocycler/deactivateBlock':'关闭温控','thermocycler/deactivateLid':'关闭热盖',
  'thermocycler/runProfile':'运行温控程序','thermocycler/runExtendedProfile':'运行温控程序',
  'thermocycler/startRunExtendedProfile':'启动温控程序','temperatureModule/deactivate':'关闭温度模块',
  'temperatureModule/setTargetTemperature':'调整温度','temperatureModule/waitForTemperature':'等待达到目标温度',
  'heaterShaker/setTargetTemperature':'调整加热温度','heaterShaker/waitForTemperature':'等待达到目标温度',
  savePosition:'记录位置',configureForVolume:'更新量程',captureImage:'记录图像',getNextTip:'定位下一个枪头',
  getTipPresence:'读取枪头状态',verifyTipPresence:'检查枪头状态',createCSV:'新建表格',csvWriteRow:'写入表格',
  home:'归位', comment:'说明', loadPipette:'登记移液器', loadModule:'登记模块', loadLabware:'定位耗材',
  loadLid:'定位盖体', moveLabware:'转移耗材', moveToWell:'移至孔位', moveToCoordinates:'移至坐标',
  moveRelative:'相对移动', 'robot/moveTo':'移动挂载', 'robot/moveAxesTo':'按轴定位',
  'robot/moveAxesRelative':'按轴移动', 'robot/openGripperJaw':'张开夹爪', 'robot/closeGripperJaw':'闭合夹爪',
  'thermocycler/openLid':'热循环仪开盖', 'thermocycler/closeLid':'热循环仪关盖',
  'heaterShaker/openLabwareLatch':'打开锁扣', 'heaterShaker/closeLabwareLatch':'关闭锁扣',
  'heaterShaker/setAndWaitForShakeSpeed':'振荡', 'heaterShaker/deactivateShaker':'停止振荡',
  'absorbanceReader/openLid':'读板仪开盖','absorbanceReader/closeLid':'读板仪关盖',
  retractAxis:'收回挂载', waitForDuration:'等待', waitForResume:'等待继续', pause:'暂停',
  setRailLights:'轨道灯', setStatusBar:'状态灯', pickUpTip:'取枪头',dropTip:'退枪头',
  dropTipInPlace:'原位退枪头',aspirate:'吸液',dispense:'排液',createTimer:'计时开始',waitForTasks:'等待任务',
  touchTip:'碰壁', liquidProbe:'液面探测', tryLiquidProbe:'尝试探测液面', loadLiquid:'登记液体',
  aspirateInPlace:'原位吸液', dispenseInPlace:'原位排液', airGapInPlace:'吸入空气',
  aspirateWhileTracking:'动态吸液', dispenseWhileTracking:'动态排液', prepareToAspirate:'准备吸液',
  blowout:'吹出', blowOutInPlace:'原位吹出', 'unsafe/blowOutInPlace':'原位吹出',
  'flexStacker/retrieve':'送出载具','flexStacker/store':'收回载具',reloadLabware:'重新定位耗材',
}

// Binary search on exact milliseconds. A marker on a shared boundary belongs
// to the next interval; markers retain their original source for inspection.
export function lastAt<T>(items:readonly T[], ms:number, key:(value:T)=>number) {
  let lo = 0, hi = items.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (key(items[mid]) <= ms) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

// Use the same pixel arithmetic as the rail, including fractional widths
// and dense groups sharing one timestamp. Skip directly to the next gap.
function nextPixel(rows:readonly Entry[], lo:number, scale:number, pixel:number, gap:number, origin=0) {
  let hi=rows.length
  while (lo<hi) {
    const mid=(lo+hi)>>>1
    if((rows[mid].at-origin)*scale-pixel<gap)lo=mid+1
    else hi=mid
  }
  return lo
}

const bySource=(row:Entry)=>row.source
const inStepOrder=(rows:readonly Entry[])=>rows.every((r,i)=>i===0 || rows[i-1].source<=r.source)

function readable(type:string) {
  const parts=type.split('/').map(word=>word.replace(/([a-z])([A-Z])/g,'$1 $2')
    .replace(/ [A-Z](?=[a-z])/g,c=>c.toLowerCase()).replace(/^./,c=>c.toUpperCase()))
  return parts.join(' · ')
}

function indexCue(cue:Cue, source:number): Entry {
  const type = cue.command.commandType
  const en = readable(type)
  const name = Object.hasOwn(names,type) ? names[type] : en
  const message = commandMessage(cue.command)
  const detail = typeof message === 'string' && message ? ' · '+message : ''
  const manual=cue.events?.find(e=>e.kind==='manual')
  return {
    lane:'commands', source, at:cue.start, end:cue.end, kind:type,
    label:manual?.label??name+detail, en:manual?.en??en+detail, priority:cue.issue?'error':cue.pause?'pause':'normal',
  }
}

export function navigationIndex({cues,duration,finish}:{cues:readonly Cue[];duration:number;
  finish?:{start:number;end:number}}) {
  const commands = cues.map(indexCue)
  const segments: Entry[] = []
  const events: Entry[] = []
  cues.forEach((cue,i) => {
    const row = commands[i]
    for (const s of cue.segments ?? []) {
      segments.push({lane:'segments',source:i,at:s.start,end:s.end,kind:s.kind,label:s.label,en:s.en,priority:'normal'})
    }
    // Each source, phase and exact timestamp gets one annotation, even if a
    // renderer provided separate findings for individual scene objects.
    let phases: Map<string,Difference[]> | undefined
    for (const e of cue.events ?? []) {
      const entry:Entry={lane:'events',source:i,at:e.at,end:e.at,kind:e.kind,label:e.label,en:e.en,
        priority:row.priority}
      if (e.differences?.length) {
        const key=e.kind+'@'+e.at
        phases??=new Map()
        const prior=phases.get(key)
        if (prior) {
          for (const d of e.differences)prior.push(d)
          continue
        }
        if (!cue.issue) entry.priority='difference'
        const items=[...e.differences]
        entry.differences=items
        phases.set(key,items)
      }
      events.push(entry)
    }
    if (phases && row.priority==='normal') row.priority='difference'
    if (cue.issue || (!cue.events?.some(e=>e.kind!=='diagnostic') && (cue.pause || row.kind==='comment' || row.kind==='waitForDuration'))) {
      events.push({...row,lane:'events',end:row.at})
    }
  })
  if(finish && finish.end>finish.start){
    const phase:Entry={lane:'segments',source:cues.length-1,at:finish.start,end:finish.end,
      kind:'finishHome',label:'运行收尾 · 归位',en:'Run cleanup · Home',priority:'normal'}
    segments.push(phase)
    events.push({...phase,lane:'events',end:phase.at})
  }
  segments.sort((a,b)=>a.at-b.at)
  events.sort((a,b)=>a.at-b.at)
  const differences:Entry[]=[], flags:number[]=[]
  events.forEach((e,i)=>{
    if(e.differences?.length)differences.push({...e,lane:'differences'})
    if(e.priority!=='normal')flags.push(i)
  })
  const lanes = {commands,segments,events,differences}
  // Time-sorted entries normally retain source order. If two cues overlap
  // across a boundary, preserve their exact display order for numbered jumps.
  const ordered={commands:true,segments:inStepOrder(segments),events:inStepOrder(events),differences:inStepOrder(differences)}
  // Numbered searches, seeking and normal playback need no case-folded copy.
  // Only materialize text for commands reached by a free-text query.
  const search: string[] = []
  let previous: {rows:readonly Entry[];query:string;result:readonly Entry[]}|undefined
  function commandText(i:number) {
    const row=commands[i], cue=cues[i]
    let text=row.kind+' '+row.label+' '+row.en
    for(const s of commandTerms(cue)){
      if(typeof s==='string')text+=' '+s
    }
    return text.toLowerCase()
  }
  function details(action:Entry): Marker {
    return {fraction:action.at/Math.max(1,duration),priority:'difference',action,
      entries:(action.differences??[]).map(detail=>({
        lane:'differences',source:action.source,at:action.at,end:detail.untilMs??action.at,priority:'difference',
        kind:detail.code,label:detail.detail,en:detail.detailEn,detail,
      }))}
  }
  const starts = (e:Entry) => e.at
  // Repeated scrubs compare only numbers, avoiding random reads of the
  // larger entry objects on every binary-search probe.
  const segmentTimes=segments.map(starts)
  // Hide only scene annotations. Keep the underlying boundary, pause and
  // stop events, and never mutate the report or its cached navigation rows.
  function withoutHints() {
    const clean=(row:Entry):Entry=>row.priority==='difference' || row.differences ?
      {...row,differences:undefined,priority:cues[row.source].issue?'error':cues[row.source].pause?'pause':'normal'} : row
    const visible=events.filter(e=>e.kind!=='diagnostic').map(clean)
    const flags:number[]=[]
    visible.forEach((e,i)=>{if(e.priority!=='normal')flags.push(i)})
    return {commands:commands.map(clean),segments,events:visible,differences:[] as Entry[],flags}
  }
  let clean:ReturnType<typeof withoutHints>|undefined
  const view=(markers:boolean)=>markers?lanes:(clean??=withoutHints())
  function find(lane:Lane, query:string, group?:Marker, markers=true): readonly Entry[] {
    const rows = group?.entries ?? view(markers)[lane]
    const q = query.trim().toLowerCase()
    if (!q) {
      // Closing the browser or clearing a search releases the text cache.
      search.length=0
      previous=undefined
      return rows
    }
    const filter=/^(mode|type|timing):(.+)$/.exec(q)
    const tag=/^(code|severity):(.+)$/.exec(q)
    if(tag){
      previous=undefined
      const match=(d:Difference)=>(tag[1]==='code'?d.code:d.severity??'warning').toLowerCase()===tag[2].trim()
      return rows.filter(row=>row.differences?.some(match) || (row.detail && match(row.detail)))
    }
    if(filter){
      previous=undefined
      const value=filter[2].trim()
      return rows.filter(row=>{
        const cue=cues[row.source], type=cue.command.commandType
        if(cue.issue && filter[1]!=='type')return false
        const key=filter[1]==='mode'?routeOf(type):filter[1]==='timing'?cue.timing:type
        return key?.toLowerCase()===value
      })
    }
    if (/^#?\d+$/.test(q)) {
      previous=undefined
      const step = Number(q.replace('#',''))-1
      if (step<0 || step>=commands.length) return []
      if (group || !ordered[lane]) return rows.filter(r=>r.source===step)
      if (lane==='commands') return [rows[step]]
      return rows.slice(lastAt(rows,step-1,bySource)+1,lastAt(rows,step,bySource)+1)
    }
    const match=(d:Difference)=>[d.subject,d.code,d.detail,d.detailEn,d.evidence,d.severity??'warning',d.mouth,d.well].join(' ').toLowerCase().includes(q)
    // Repeated segments often share one caption across thousands of steps.
    // Keep just the last match per kind, scoped to this query.
    const labels=new Map<string,{label:string;en:string;matches:boolean}>()
    let source=-1, sourceMatch=false
    // Typing one more character can only narrow a substring search within
    // the same lane or group. Step numbers above are exact, not prefixes.
    const candidates=previous?.rows===rows && q.startsWith(previous.query)?previous.result:rows
    const result=candidates.filter(r=>{
      if (r.source!==source) {
        source=r.source
        sourceMatch=(search[source]??=commandText(source)).includes(q)
      }
      if (sourceMatch || r.differences?.some(match) || (r.detail && match(r.detail))) return true
      if (r.lane==='commands') return false
      const prior=labels.get(r.kind)
      if (prior && prior.label===r.label && prior.en===r.en) return prior.matches
      const matches=[r.kind,r.label,r.en].join(' ').toLowerCase().includes(q)
      labels.set(r.kind,{label:r.label,en:r.en,matches})
      return matches
    })
    previous={rows,query:q,result}
    return result
  }

  // Bound the work per paint by the available pixels, not the length of the
  // file. Density affects the overview only; every original entry is reachable.
  let lastWidth = -1
  let overview:{ticks:number[];markers:Marker[]} = {ticks:[],markers:[]}
  let lastMarkers=true,lastFrom=0,lastTo=duration
  // Project only the requested interval. Locate its first event and flag by
  // binary search, so zoom never has to scan the prefix of a long recording.
  function project(width:number, showMarkers=true, from=0, to=duration) {
    const size = Math.max(1,Math.floor(width))
    if (size === lastWidth && lastMarkers===showMarkers && from===lastFrom && to===lastTo) return overview
    lastFrom=from
    lastTo=to
    lastWidth = size
    lastMarkers=showMarkers
    const points=view(showMarkers).events
    const flagged=showMarkers?flags:clean!.flags
    const ticks:number[] = []
    const markers:Marker[] = []
    const scale = size / Math.max(.001,to-from)
    let tick=nextPixel(commands,0,scale,0,4,from)
    while(tick<commands.length) {
      const pixel=(commands[tick].at-from)*scale
      if(pixel>=size)break
      ticks.push(pixel)
      tick=nextPixel(commands,tick+1,scale,pixel,4,from)
    }
    let start=nextPixel(points,0,scale,0,0,from)
    let flag=lastAt(flagged,start-1,value=>value)+1
    const limit=lastAt(points,to,starts)+1
    while(start<limit) {
      const fraction=(points[start].at-from)*scale/size
      const end=Math.min(limit,nextPixel(points,start+1,scale,fraction*size,36,from))
      let priority=points[start].priority
      while(flag<flagged.length && flagged[flag]<end) {
        const level=points[flagged[flag++]].priority
        if(precedence[level]>precedence[priority])priority=level
      }
      markers.push({fraction,priority,entries:points.slice(start,end)})
      start=end
    }
    return overview={ticks,markers}
  }
  function adjacent(lane:Lane, ms:number, direction:-1|1) {
    const rows=lanes[lane]
    const end=lastAt(rows,ms,starts)
    if (direction===1) return rows[end+1]
    let before=end
    while (before>=0 && rows[before].at===ms) before--
    return before>=0?rows[before]:undefined
  }
  function active(ms:number) {
    const row = segments[lastAt(segmentTimes,ms,value=>value)]
    return row && ms<row.end ? row : undefined
  }
  return {commands,segments,events,differences,details,find,project,adjacent,active}
}

/** A virtual window into a lane. Filtering and scrolling never move the playhead. */
export function timelineBrowser(recording:Parameters<typeof navigationIndex>[0]) {
  const index = navigationIndex(recording)
  let lane: Lane = 'commands'
  let query = ''
  let group: Marker | undefined
  let rows: readonly Entry[] = index.commands
  let open = false
  let optionsOpen = false
  let markers=true
  let category:Category='all'
  const categories = new Set<Category>(['all'])
  for(const row of index.differences) for(const d of row.differences??[]) categories.add(categoryFor(d))
  let first = 0
  let capacity = 1
  let center: number | undefined
  function scroll(n:number) {
    first = Math.max(0, Math.min(rows.length-capacity, first+Math.trunc(n)))
  }
  function filter(value:string) {
    query=value
    rows=index.find(lane,query,group,markers)
    if(category!=='all') rows=rows.filter(row=>row.differences?.some(d=>categoryFor(d)===category))
    first=0
    center=undefined
  }
  function show(tab:Lane, at:number, marker?:Marker) {
    category='all'
    optionsOpen=false
    open=true
    lane=tab
    group=marker
    filter(marker?'':query)
    if (marker?.priority==='difference' && !marker.action) {
      first=Math.max(0,rows.findIndex(r=>r.differences?.length))
    }
    if (!query && !marker) center=at
  }
  function visible(count:number) {
    capacity=Math.max(1,Math.floor(count))
    if (center!==undefined) {
      first=lastAt(rows,center,row=>row.at)-Math.floor(capacity/2)
      center=undefined
    }
    scroll(0)
    return rows.slice(first,first+capacity)
  }
  return {
    index,show,scroll,filter,visible,
    close(){open=false;optionsOpen=false;category='all';group=undefined;filter('')},
    showOptions(){optionsOpen=true},
    get optionsOpen(){return optionsOpen},
    setMarkers(value:boolean){
      if(value===markers)return
      markers=value
      if(!value){
        category='all'
        group=undefined
        if(lane==='differences')lane='events'
      }
      filter(query)
    },
    get markers(){return markers},
    get category(){return category},
    cycleCategory(){
      const values=[...categories]
      category=values[(values.indexOf(category)+1)%values.length]
      filter(query)
    },
    get multipleCategories(){return categories.size>2},
    get open(){return open},
    get query(){return query},
    get lane(){return lane},
    get group(){return group},
    get rows(){return rows},
    get first(){return first},
    get capacity(){return capacity},
  }
}
