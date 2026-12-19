import { Vector3, type Object3D } from 'three'
import type { FilePlayback } from '../flex/playback/player.ts'
import type { Cue } from '../flex/playback/timeline.ts'
import type { PlaybackMachine } from '../flex/playback/viewTypes.ts'
import type { Entry } from '../flex/timeline/navigation.ts'
import { inspectionHelpers } from './inspectionHelpers.ts'

type Preview = NonNullable<FilePlayback['current']>
type Debug = { playback: FilePlayback; machine: PlaybackMachine; scene: Object3D; invalidate(): void }
const ms = (t:number) => t.toFixed(1) + ' ms'
const mm = (v:Vector3) => [v.x,-v.z,v.y].map(value => (value*1000).toFixed(2)).join('  ')

// Display-only fixture. Like dropped files it uses the one replay owner, its
// normal decoder and its own assembly rollback. Never auto-open it on startup.
function sample() {
  const moduleId = 'preview-lid'
  const commands = [
    { commandType:'loadModule', params:{ model:'thermocyclerModuleV2', location:{ slotName:'B1' } }, result:{ moduleId } },
    { commandType:'setRailLights', params:{on:false} },
    { commandType:'thermocycler/openLid', params:{moduleId} },
    { commandType:'setRailLights', params:{on:true} },
    { commandType:'thermocycler/closeLid', params:{moduleId} },
  ].map((c,i)=>({id:'visual-'+i,status:'succeeded',...c}))
  return new File([JSON.stringify({commands,metadata:{protocolName:'开发预览 · 盖体与轨道灯'}})],'visual.json')
}

function subjects({ command: { commandType:type, params:p, result:r } }: Cue) {
  const ids = [p.labwareId,r.labwareId,p.moduleId,r.moduleId,p.pipetteId,r.pipetteId,
    p.location?.moduleId,p.newLocation?.moduleId].filter((id):id is string=>typeof id==='string')
  if (p.strategy==='usingGripper' || type.includes('GripperJaw')) ids.push('夹爪')
  if (!ids.length) ids.push(/^set(RailLights|StatusBar)/.test(type) ? '灯光' : '主机')
  return ids
}

const template = `
<style>
:host{all:initial;display:block;position:fixed;top:14px;right:14px;width:min(350px,calc(100vw - 28px));max-height:calc(100dvh - 28px);overflow:auto;overscroll-behavior:contain;z-index:10000;background:#11222df7;border:1px solid #4a637380;border-radius:14px;color:#e1edf5;font:13px/1.5 system-ui,sans-serif;box-shadow:0 16px 50px #0004}
*{box-sizing:border-box;min-width:0}header,.row,footer{display:flex;align-items:center;gap:7px}
header{justify-content:space-between;border-bottom:1px solid #ffffff1c;padding:10px 14px;font-size:15px;font-weight:650}
header span{font-size:11px;color:#87e1c5;letter-spacing:.08em;margin-left:8px}
section{padding:12px 14px}.row{margin:7px 0}button,select,input{border:1px solid #425560;border-radius:7px;font:inherit;color:inherit;background:#213643;padding:6px 8px;accent-color:#71dfc6}
button{cursor:pointer}button:hover{border-color:#9cddcf}select,#filter{display:block;width:100%}input[type=range]{padding:0;width:100%;margin:8px 0}
output{font-size:12px;color:#9fc3cd;display:block;margin-top:8px}pre{font:12px/1.6 Consolas,monospace;color:#cae1ea;white-space:pre-wrap;overflow-wrap:anywhere;background:#0b1922;border-radius:8px;padding:8px 10px;margin:8px 0}
footer{justify-content:space-between;flex-wrap:wrap}label{display:flex;align-items:center;white-space:nowrap;gap:3px}
#play,#sample{background:#75e0c4;color:#102d28;font-weight:650;border-color:transparent}#play,#rate{flex:1}small{color:#aec1ca;font-size:12px}
</style>
<header><div>机械动作审阅<span>DEV</span></div><button id="close" title="Ctrl + Alt + M">关闭</button></header>
<section id="idle"><small id="intro">可导入回放文件，或使用临时的空场景样例。</small><div class="row"><button id="sample">预览盖体和灯光</button></div></section>
<section id="active" hidden>
<div class="row"><select id="device" aria-label="筛选对象"></select><input type="search" id="filter" placeholder="动作、ID 或步骤号" aria-label="筛选动作"></div>
<select id="clip" aria-label="动作片段"></select>
<output id="time"></output>
<input id="position" type="range" min="0" max="1" step="any" aria-label="片段时间"/>
<footer><button id="first">起点</button><button id="back">−1 帧</button><button id="play">播放</button><button id="next">+1 帧</button><button id="last">终点</button></footer>
<div class="row"><label><input type="checkbox" id="loop">循环</label><button id="slow">慢放 ¼×</button><small>时长</small><select id="rate" aria-label="临时调整时长"><option>0.5</option><option selected>1</option><option>2</option><option>4</option><option>8</option></select><small>倍</small></div>
<select id="events" aria-label="跳到当前命令事件"></select>
<pre id="details"></pre>
<footer><label><input id="axes" type="checkbox">轴线</label><label><input id="bounds" type="checkbox">包围盒</label><label><input id="trace" type="checkbox">运动留迹</label></footer>
<output>每帧 1/60 秒 · 关闭后恢复播放位置与速度</output>
</section>`

function inspect(debug:Debug) {
  const { playback: player, machine } = debug
  const host = document.createElement('aside')
  host.id='motion-inspector'
  const root = host.attachShadow({mode:'open'})
  root.innerHTML=template
  root.addEventListener('keydown',e=>e.stopPropagation())
  root.addEventListener('wheel',e=>e.stopPropagation())
  document.body.append(host)
  const $ = (id:string) => root.getElementById(id)!
  const select = (id:string) => $(id) as HTMLSelectElement
  const input = (id:string) => $(id) as HTMLInputElement
  const helpers = inspectionHelpers(debug.scene)
  const list=select('clip'), filter=input('filter'), device=select('device'), events=select('events')
  const slider=input('position'), rate=select('rate')
  let bound:Preview|undefined, own:Preview|undefined, opening:Promise<void>|undefined
  let saved={time:0, speed:1, playing:false}
  let row:Entry|undefined, frame=0, playing=false, lastTime=-1
  const objects = new Map<string,Object3D>()
  function jump(time:number) {
    playing=false
    player.jump(time)
    lastTime=-1
  }
  function start() {
    if (!bound || !row || player.error) return
    const {clock}=bound
    if (clock.time<row.at || clock.time>=row.end) jump(row.at)
    clock.setSpeed(1/Number(rate.value))
    playing=true
    if (!clock.playing) player.toggle()
  }
  function choose(next:Entry|undefined, seek=true) {
    if (!bound) return
    row=next
    lastTime=-1
    playing=false
    const clock=bound.clock
    if (clock.playing) player.toggle()
    clock.previewEnd=row?.end
    events.replaceChildren(new Option('当前命令的关键事件',''))
    if (row) {
      for (const entry of bound.movie.cues[row.source].events ?? []) {
        events.add(new Option(entry.label+' · '+ms(entry.at),String(entry.at)))
      }
      if (seek) jump(row.at)
    }
    for (const id of ['position','first','back','play','next','last','slow','loop','rate']) {
      $(id).toggleAttribute('disabled',!row)
    }
    events.disabled=events.length===1
    helpers.update(undefined,0,false,false,false)
    debug.invalidate()
  }
  const rows:Entry[]=[]
  function populate(initial=false) {
    if (!bound) return
    const {index}=bound.browser
    const {cues}=bound.movie
    const q=filter.value.trim()
    const matched=new Set(index.find('commands',q).map(e=>e.source))
    const segmentHits=new Set(index.find('segments',q))
    rows.length=0
    const options:HTMLOptionElement[]=[]
    const byCue = new Map<number,Entry[]>()
    for (const s of index.segments) {
      if (!byCue.has(s.source)) byCue.set(s.source,[])
      byCue.get(s.source)!.push(s)
    }
    for (const cmd of index.commands) {
      const cue=cues[cmd.source]
      if (cue.issue || (device.value && !subjects(cue).includes(device.value))) continue
      const segments=byCue.get(cmd.source) ?? []
      for (const entry of [cmd,...segments]) {
        if (entry.end<=entry.at || (!matched.has(entry.source) && !segmentHits.has(entry))) continue
        options.push(new Option('#'+(entry.source+1)+' '+(entry===cmd?'':'↳ ')+entry.label+' · '+ms(entry.end-entry.at),String(rows.length)))
        rows.push(entry)
      }
    }
    list.replaceChildren(...options)
    if (!rows.length) list.add(new Option('未找到匹配片段',''))
    list.selectedIndex=initial ? Math.max(0,rows.indexOf(index.commands[bound.clock.index])) : 0
    choose(rows[list.selectedIndex],!initial)
  }
  function bind(view:Preview|undefined) {
    bound=view
    objects.clear()
    $('idle').hidden=!!view
    $('active').hidden=!view
    playing=false
    helpers.update(undefined,0,false,false,false)
    debug.invalidate()
    if (!view) return
    const {movie,clock}=view
    saved={time:clock.time,speed:clock.speed,playing:clock.playing}
    const {layout,cues}=movie
    const add = (id:string,instance?:string) => {
      const node=instance && machine.installed.get(instance)
      if (node) objects.set(id,node)
    }
    for (const [id,ware] of layout.wares) add(id,ware.instance)
    for (const [id,slot] of [...layout.modules,...layout.pipettes]) add(id,layout.assembly[slot]?.id)
    add('夹爪',layout.assembly.extension?.id)
    const ids=new Set(cues.flatMap(subjects))
    device.replaceChildren(new Option('全部设备与对象',''))
    for (const id of ids) {
      const name=layout.moduleParts.get(id) ?? layout.wares.get(id)?.name ?? layout.pipettes.get(id)
      device.add(new Option(name ? name+' · '+id : id,id))
    }
    filter.value=''
    rate.value='1'
    populate(true)
  }
  function refresh() {
    if (!player.loading && bound!==player.current) bind(player.current)
    if (!bound) {
      $('sample').toggleAttribute('disabled',!player.canOpen())
      return
    }
    if (!row) {
      $('time').textContent='请调整筛选条件'
      $('details').textContent='—'
      return
    }
    const {movie,clock}=bound
    if (playing && clock.time>=row.end) {
      if (input('loop').checked && !document.hidden) {
        jump(row.at)
        start()
      } else jump(row.end)
    } else if (!clock.playing) playing=false
    $('play').textContent=clock.playing?'暂停':'播放'
    if (clock.time===lastTime) return
    lastTime=clock.time
    const cue=movie.cues[row.source]
    const id=device.value || subjects(cue)[0]
    const object=objects.get(id) ?? machine.root
    const target=(object===machine.root ? undefined :
      object.getObjectByName('LID_HEATED_FACE_MESH') ?? object.getObjectByName('SHAKER_PLATFORM') ??
      object.getObjectByName('zLift')) ?? object
    const parent=object.parent
    const owner=Array.from(objects).find(([,n])=>n===parent)?.[0] ?? parent?.userData.slot ?? parent?.name ?? '—'
    const xyz=machine.root.worldToLocal(object.getWorldPosition(new Vector3()))
    const joint=target!==object ? machine.root.worldToLocal(target.getWorldPosition(new Vector3())) : null
    const span=row.end-row.at
    slider.value=String((clock.time-row.at)/span)
    $('time').textContent=ms(clock.time)+' · 片段 '+ms(span)+' · 调整后 '+ms(span*Number(rate.value))
    $('details').textContent=[
      '命令  '+cue.command.id+' · '+cue.command.commandType,
      '对象  '+id+(object.visible?'':' · 隐藏'),
      '父级  '+(object===machine.root?'场景':owner || 'Flex'),
      '本机  '+mm(xyz)+' mm',
      '局部  '+mm(object.position)+' mm',
      ...(joint ? ['关节  '+mm(joint)+' mm'] : []),
    ].join('\n')
    helpers.update(object.visible?target:undefined,clock.time,input('axes').checked,input('bounds').checked,input('trace').checked)
    debug.invalidate()
  }
  function update() {
    refresh()
    frame=requestAnimationFrame(update)
  }
  $('sample').onclick=()=>{
    if (opening || !player.canOpen()) return
    opening=player.open(sample()).then(()=>{
      own=player.current
      if (!own) $('intro').textContent='预览加载失败，请确认当前装配已退出编辑。'
    }).finally(()=>{opening=undefined})
  }
  list.onchange=()=>choose(rows[list.selectedIndex])
  device.onchange=filter.oninput=()=>populate()
  events.onchange=()=>{
    if (events.value) jump(Number(events.value))
    events.selectedIndex=0
  }
  $('first').onclick=()=>row && jump(row.at)
  $('last').onclick=()=>row && jump(row.end)
  slider.oninput=()=>row && jump(row.at+Number(slider.value)*(row.end-row.at))
  function step(d:number) {
    if (row && bound) jump(Math.max(row.at,Math.min(row.end,bound.clock.time+d*1000/60)))
  }
  $('next').onclick=()=>step(1)
  $('back').onclick=()=>step(-1)
  $('play').onclick=()=>bound?.clock.playing ? jump(bound.clock.time) : start()
  $('slow').onclick=()=>{ rate.value='4'; lastTime=-1; start() }
  rate.onchange=()=>{ lastTime=-1; if (playing) start() }
  for (const id of ['trace','bounds','axes']) input(id).onchange=()=>{lastTime=-1}
  update()
  return {close:$('close'), async dispose() {
    cancelAnimationFrame(frame)
    helpers.dispose()
    host.remove()
    debug.invalidate()
    if (opening) await opening
    if (own && own===player.current) await player.close()
    else if (bound && bound===player.current) {
      const clock=bound.clock
      clock.previewEnd=undefined
      clock.setSpeed(saved.speed)
      player.jump(saved.time)
      if (saved.playing && !document.hidden) player.toggle()
    }
  }}
}

export function motionInspector(debug:Debug) {
  if (!import.meta.env.DEV) return
  let panel:ReturnType<typeof inspect>|undefined
  let disposing=false
  async function close() {
    if (!panel || disposing) return
    disposing=true
    try { await panel.dispose() } finally { panel=undefined; disposing=false }
  }
  function toggle(event:KeyboardEvent) {
    if (event.repeat) return
    const shortcut=event.ctrlKey && event.altKey && event.code==='KeyM'
    if (!shortcut && !(event.key==='Escape' && panel)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (panel) void close()
    else {
      panel=inspect(debug)
      panel.close.onclick=close
    }
  }
  window.addEventListener('keydown',toggle,true)
  import.meta.hot?.dispose(()=>{
    window.removeEventListener('keydown',toggle,true)
    void close()
  })
}
