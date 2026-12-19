import type { Cue } from '../playback/timeline.ts'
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
  const search: string[] = []
  cues.forEach((cue,i) => {
    const row = commands[i]
    const {id,key,params:p,result:r} = cue.command
    search.push([row.kind,row.label,id,key,p.moduleId,p.labwareId,p.pipetteId,p.wellName,p.loadName,
      p.location?.slotName,p.newLocation?.slotName,r.moduleId,r.pipetteId,r.labwareId,cue.issue]
      .filter(s=>typeof s==='string').join(' ').toLowerCase())
    for (const s of cue.segments ?? []) {
      segments.push({lane:'segments',source:i,at:s.start,end:s.end,kind:s.kind,label:s.label,en:s.en,priority:'normal'})
    }
    // Each source, phase and exact timestamp gets one annotation, even if a
    // renderer provided separate findings for individual scene objects.
    const phases=new Map<string,Entry>()
    for (const e of cue.events ?? []) {
      const entry:Entry={lane:'events',source:i,at:e.at,end:e.at,kind:e.kind,label:e.label,en:e.en,
        priority:row.priority}
      if (e.differences?.length) {
        const key=e.kind+'@'+e.at
        const prior=phases.get(key)
        if (prior?.differences) {
          prior.differences=[...prior.differences,...e.differences]
          continue
        }
        if (!cue.issue) entry.priority='difference'
        entry.differences=e.differences
        phases.set(key,entry)
      }
      events.push(entry)
    }
    if (phases.size && row.priority==='normal') row.priority='difference'
    if (cue.issue || (!cue.events?.length && (cue.pause || row.kind==='comment' || row.kind==='waitForDuration'))) {
      events.push({...row,lane:'events',end:row.at})
    }
  })
  segments.sort((a,b)=>a.at-b.at)
  events.sort((a,b)=>a.at-b.at)
  const differences=events.filter(e=>e.differences?.length).map<Entry>(e=>({...e,lane:'differences'}))
  const lanes = {commands,segments,events,differences}
  function details(action:Entry): Marker {
    return {fraction:action.at/Math.max(1,duration),priority:'difference',action,
      entries:(action.differences??[]).map(detail=>({
        lane:'differences',source:action.source,at:action.at,end:action.at,priority:'difference',
        kind:detail.code,label:detail.detail,en:detail.detailEn,detail,
      }))}
  }
  const starts = (e:Entry) => e.at
  function find(lane:Lane, query:string, group?:Marker): readonly Entry[] {
    const rows = group?.entries ?? lanes[lane]
    const q = query.trim().toLowerCase()
    if (!q) return rows
    if (/^#?\d+$/.test(q)) {
      const step = Number(q.replace('#',''))-1
      return rows.filter(r=>r.source===step)
    }
    const match=(d:Difference)=>[d.subject,d.code,d.detail,d.detailEn,d.evidence].join(' ').toLowerCase().includes(q)
    return rows.filter(r=>search[r.source].includes(q) || r.differences?.some(match) || (r.detail && match(r.detail)) ||
      (r.lane!=='commands' && [r.kind,r.label,r.en].join(' ').toLowerCase().includes(q)))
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
    let last = 0
    for (const row of commands) {
      const px = row.at*scale
      if (px-last >= 4 && px<size) {
        ticks.push(px)
        last=px
      }
    }
    for (const row of events) {
      const pixel = row.at*scale
      const group = markers.at(-1)
      if (!group || pixel-group.fraction*size >= 36) {
        markers.push({fraction:pixel/size,priority:row.priority,entries:[row]})
      } else {
        group.entries.push(row)
        if (precedence[row.priority]>precedence[group.priority]) group.priority=row.priority
      }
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
    const row = segments[lastAt(segments,ms,starts)]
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
