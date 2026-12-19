import type { Cue } from '../playback/timeline.ts'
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

const names: Record<string,string> = {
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
  dropTipInPlace:'原位退枪头',aspirate:'吸液',dispense:'分液',createTimer:'计时开始',waitForTasks:'等待任务',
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
function nextPixel(rows:readonly Entry[], lo:number, scale:number, pixel:number, gap:number) {
  let hi=rows.length
  while (lo<hi) {
    const mid=(lo+hi)>>>1
    if(rows[mid].at*scale-pixel<gap)lo=mid+1
    else hi=mid
  }
  return lo
}

const bySource=(row:Entry)=>row.source
const inStepOrder=(rows:readonly Entry[])=>rows.every((r,i)=>i===0 || rows[i-1].source<=r.source)

function indexCue(cue:Cue, source:number): Entry {
  const type = cue.command.commandType
  const name = Object.hasOwn(names,type) ? names[type] : type
  const message = cue.command.params.message
  const detail = typeof message === 'string' && message ? ' · '+message : ''
  return {
    lane:'commands', source, at:cue.start, end:cue.end, kind:type,
    label:name+detail, en:type+detail, priority:cue.issue?'error':cue.pause?'pause':'normal',
  }
}

export function navigationIndex({cues,duration}:{cues:readonly Cue[];duration:number}) {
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
    if (cue.issue || (!cue.events?.length && (cue.pause || row.kind==='comment' || row.kind==='waitForDuration'))) {
      events.push({...row,lane:'events',end:row.at})
    }
  })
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
    const {id,key,params:p,result:r}=cue.command
    let text=row.kind+' '+row.label
    for(const s of [id,key,p.moduleId,p.labwareId,p.pipetteId,p.wellName,p.loadName,
      p.location?.slotName,p.newLocation?.slotName,r.moduleId,r.pipetteId,r.labwareId,cue.issue]){
      if(typeof s==='string')text+=' '+s
    }
    return text.toLowerCase()
  }
  function details(action:Entry): Marker {
    return {fraction:action.at/Math.max(1,duration),priority:'difference',action,
      entries:(action.differences??[]).map(detail=>({
        lane:'differences',source:action.source,at:action.at,end:action.at,priority:'difference',
        kind:detail.code,label:detail.detail,en:detail.detailEn,detail,
      }))}
  }
  const starts = (e:Entry) => e.at
  // Repeated scrubs compare only numbers, avoiding random reads of the
  // larger entry objects on every binary-search probe.
  const segmentTimes=segments.map(starts)
  function find(lane:Lane, query:string, group?:Marker): readonly Entry[] {
    const rows = group?.entries ?? lanes[lane]
    const q = query.trim().toLowerCase()
    if (!q) {
      // Closing the browser or clearing a search releases the text cache.
      search.length=0
      previous=undefined
      return rows
    }
    const filter=/^(mode|type|timing):(.+)$/.exec(q)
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
      if (lane==='commands') return [commands[step]]
      return rows.slice(lastAt(rows,step-1,bySource)+1,lastAt(rows,step,bySource)+1)
    }
    const match=(d:Difference)=>[d.subject,d.code,d.detail,d.detailEn,d.evidence].join(' ').toLowerCase().includes(q)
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
  function project(width:number) {
    const size = Math.max(1,Math.floor(width))
    if (size === lastWidth) return overview
    lastWidth = size
    const ticks:number[] = []
    const markers:Marker[] = []
    const scale = size / Math.max(1,duration)
    let tick=nextPixel(commands,0,scale,0,4)
    while(tick<commands.length) {
      const pixel=commands[tick].at*scale
      if(pixel>=size)break
      ticks.push(pixel)
      tick=nextPixel(commands,tick+1,scale,pixel,4)
    }
    let start=0, flag=0
    while(start<events.length) {
      const fraction=events[start].at*scale/size
      const end=nextPixel(events,start+1,scale,fraction*size,36)
      let priority=events[start].priority
      while(flag<flags.length && flags[flag]<end) {
        const level=events[flags[flag++]].priority
        if(precedence[level]>precedence[priority])priority=level
      }
      markers.push({fraction,priority,entries:events.slice(start,end)})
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
  let first = 0
  let capacity = 1
  let center: number | undefined
  function scroll(n:number) {
    first = Math.max(0, Math.min(rows.length-capacity, first+Math.trunc(n)))
  }
  function filter(value:string) {
    query=value
    rows=index.find(lane,query,group)
    first=0
    center=undefined
  }
  function show(tab:Lane, at:number, marker?:Marker) {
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
    close(){open=false;group=undefined;filter('')},
    get open(){return open},
    get query(){return query},
    get lane(){return lane},
    get group(){return group},
    get rows(){return rows},
    get first(){return first},
    get capacity(){return capacity},
  }
}
