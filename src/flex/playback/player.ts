import { defaultRecording } from './builtins.ts'
import { replayPresentation,type FrameReason } from './observers.ts'
import { interventionReader } from './interventions.ts'
import { replayQuery, type ReplayQuery } from './query.ts'
import { t } from '../../i18n.ts'
import { createLibrary, type ProtocolEntry } from './library.ts'
import type { OnboardPlayback, OnboardRun } from '../display/onboardPort.ts'
import { type Recording } from './timeline.ts'
import { fileControls, saveReport } from './fileControls.ts'
import { replayStage, type StageHost, type Projection } from './stage.ts'
import { PlaybackClock } from './clock.ts'
import { replayReport, type ReplayReport } from './report.ts'
import { timelineBrowser, type Lane, type Marker } from '../timeline/navigation.ts'

type Host = StageHost & {
  menu: StageHost['menu'] & { mode?: import('../../app/session.ts').Mode }
  canvas:HTMLCanvasElement
  available(): boolean
  switching?(): boolean
  prepare(): void
  controls(show:boolean):void
  observe?(show:boolean):void
  resume(): void
  refresh(): void
  redraw(): void
  notify(message:string): void
  repaint(): void
}

type Catalog = {tab:'all'|'recent'|'builtin'|'mine';page:number;id?:string;remove?:boolean;busy?:boolean;message?:string}
type Strategy = 'verify'|'simulate'
type Preview = {
  readonly prompt:boolean
  id:string
  report?: ReplayReport
  intervention:ReturnType<typeof interventionReader>
  movie: Recording
  query:ReplayQuery
  clock: PlaybackClock
  browser: ReturnType<typeof timelineBrowser>
} & Projection

export function filePlayback(host: Host) {
  const { menu, machine, canvas } = host
  let preview: Preview | undefined
  let controlsVisible=false
  let reporting=false
  let toolsOpen=false,compact=false
  let pointA:number|undefined
  let magnification=1,startMs=0
  let loading = false
  // Dragging suspends the clock, but isn't an instruction to pause the Flex.
  let scrubbing = false
  let operatorPause = false
  let error = ''
  let repaintAt = -Infinity
  let tooltip:number|undefined
  const stage=replayStage(host,release)
  const presentation=replayPresentation(()=>preview,host.redraw)
  let catalog:Catalog|undefined
  let lastStatus='',screenAt=0
  let noteTimer:ReturnType<typeof setTimeout>|undefined
  const strategy=():Strategy=>'verify'
  let labSelection = defaultRecording
  function stopNoteTimer(){
    clearTimeout(noteTimer)
    noteTimer=undefined
  }
  const library=createLibrary(()=>{
    if(!preview && !loading)machine.screen.refreshProtocol()
    if(catalog)host.repaint()
  })
  const inputs=fileControls(canvas,{
    open,notify:message=>host.notify(message),
    hidden(){
      if (scrubbing) finishScrub(false)
      else if (preview?.clock.playing) toggle()
    },
    filter(text){
      if(!preview?.browser.open)return
      preview.browser.filter(text)
      host.repaint()
    },
    confirm(){
      const entry=preview?.browser.rows[0]
      if(entry)jump(entry.at,true)
      return !!entry
    },
    blur(){if(preview&&!loading)host.repaint()}
  })

  function showLibrary(show:boolean) {
    if (menu.mode) return
    if(show===!!catalog || catalog?.busy || (show&&!canOpen()))return
    catalog=show?{tab:'all',page:0}:undefined
    host.controls(show)
    host.refresh()
  }

  function screenPrompt(){
    if(menu.mode==='replay' && !error && !scrubbing)return preview?.clock.prompt
  }
  function showControls(show:boolean){
    if(!show && screenPrompt())return
    if (menu.mode === 'lab') return
    if(!preview||loading||host.switching?.()||show===controlsVisible)return
    controlsVisible=show
    // Standalone playback can hide chrome without releasing the camera,
    // resetting a loop or changing direction.
    if (menu.mode === 'replay') {
      toolsOpen = reporting = false
      inputs.blur()
      preview.browser.close()
      tooltip = undefined
      host.refresh()
      return
    }
    if(!show){
      const {clock}=preview
      pointA=undefined
      if(clock.reversed)clock.setReverse(false)
      if(clock.loop)clock.setLoop()
      clock.previewEnd=undefined
      readout()
      presentation.publish('rate')
      toolsOpen=false
      reporting=false
      inputs.blur()
      preview.browser.close()
      tooltip=undefined
    }
    // Capture ownership before entering the director triggers mouse.sync().
    if(show)host.controls(true)
    host.observe?.(show)
    if(!show)host.controls(false)
    host.refresh()
  }

  function release() {
    stopNoteTimer()
    scrubbing = operatorPause = false
    toolsOpen=compact=false
    pointA=undefined
    magnification=1
    startMs=0
    controlsVisible=false
    reporting=false
    inputs.blur()
    tooltip = undefined
    host.observe?.(false)
    presentation.publish('exit')
    preview?.dispose()
    preview = undefined
    lastStatus=''
    machine.screen.refreshProtocol()
  }

  async function restore() {
    await stage.restore()
    menu.busy = false
    error = ''
    host.resume()
    host.redraw()
  }

  async function close() {
    if (loading || host.switching?.() || (!preview&&!stage.occupied)) return false
    loading = true
    preview?.clock.pause()
    preview?.setIndicatorMode('busy')
    try {
      await restore()
      return true
    } catch {
      controlsVisible=true
      error = t('装配恢复失败，请重试退出', 'Restore failed. Close again to retry.')
      preview?.setIndicatorMode(undefined)
      return false
    } finally {
      loading = false
      host.refresh()
    }
  }

  const canOpen=()=>!loading&&!preview&&!stage.occupied&&!menu.busy&&host.available()
  const explain = (e: unknown) => e instanceof Error ? e.message : t('回放失败','Playback failed')

  async function open(file:File) {
    if (menu.mode === 'lab') {
      host.notify(t('请在主菜单的协议回放中导入文件', 'Import recordings from Protocol Replay on the main menu.'))
      return
    }
    const pane=catalog
    if (!pane) {
      await startSession(()=>library.importFile(file),false)
      return
    }
    if(pane.busy||!canOpen())return
    pane.busy=true
    pane.message=undefined
    host.repaint()
    try {
      const {entry}=await library.importFile(file)
      Object.assign(pane,{id:entry.id,remove:false,page:0,tab:'all'})
    } catch(e) {
      pane.message=explain(e)
    } finally {
      pane.busy=false
      host.repaint()
    }
  }
  function previewEntry(id:string,strategy:Strategy,autoplay=false) {
    // The lab owns the installed assembly. A preview request must not
    // silently substitute the recording's hardware or open director controls.
    const lab = menu.mode === 'lab'
    if (lab && (!library.get(id) || !library.check(id,menu.state).ready)) {
      host.notify(t('请先在实验室引导中检查装配。','Review the hardware in Lab guide before starting.'))
      return Promise.resolve(false)
    }
    return startSession(async()=>{
      const installed = menu.state
      const movie=await library.recording(id,lab || strategy==='verify'?installed:undefined)
      if (lab && installed !== menu.state) throw Error(t('装配已变更，请重新检查。','Layout changed. Check again.'))
      return {entry:library.get(id)!,movie}
    },lab || autoplay)
  }

  async function startSession(load:()=>Promise<{movie:Recording;entry:ProtocolEntry}>,autoplay:boolean) {
    if (!canOpen()) {
      host.notify(t('请先结束当前操作','Finish the current action first'))
      return false
    }
    if(catalog?.busy)return false
    catalog=undefined
    loading = true
    controlsVisible=!autoplay
    menu.busy = true
    menu.message = ''
    host.prepare()
    machine.syncLamps(machine.cabinLights, 'busy')
    if(controlsVisible)host.controls(true)
    host.refresh()
    try {
      const {entry,movie}=await load()
      const clock=new PlaybackClock(movie),browser=timelineBrowser(movie)
      const projection=await stage.mount(movie)
      preview={get prompt(){return !!screenPrompt()},id:entry.id,movie,clock,browser,intervention:interventionReader(movie),...projection,query:replayQuery(movie,()=>clock.time,browser.index)}
      if(autoplay && !clock.cue.issue && !clock.cue.pause)clock.play()
      readout()
      host.redraw()
      inputs.ready(movie.title)
      presentation.publish('mount')
      if(controlsVisible)host.observe?.(true)
      void library.markUsed(entry.id)
      return true
    } catch (e) {
      try {
        await restore()
        host.notify(explain(e))
      } catch {
        error = t('装配恢复失败，请重试退出', 'Restore failed. Close again to retry.')
      }
      return false
    } finally {
      loading = false
      host.refresh()
    }
  }

  function run():OnboardRun|undefined {
    if(!preview)return
    const {id,query,clock}=preview, action=query.getCurrentAction()
    const issue=error || action.issue
    const status=issue?'failed':clock.playing || (scrubbing && !clock.atLimit)?'running':
      clock.ended&&!clock.reversed?'completed':
      action.pause&&clock.time===action.startMs&&!clock.reversed?'waiting':'paused'
    const intervention=preview.intervention(status==='waiting'?clock.cue:undefined,performance.now())
    // Keep the countdown on the device without taking over the replay camera.
    const timed=menu.mode==='replay' && !scrubbing && clock.canSkipWait && action.delay?.seconds!==0
    const wait=action.delay ?? (timed ? {seconds:(action.endMs-action.startMs)/1000,message:action.message} : undefined)
    const delay=wait && !issue && status!=='completed'
      ? {...wait,remainingMs:Math.max(0,action.endMs-clock.time),skippable:timed} : undefined
    return {id,title:query.title,status,step:action.step,total:query.totalSteps,issue,intervention,delay,
      elapsedMs:clock.time,percent:Math.floor(clock.time/query.durationMs*100),actionAt:query.getAction}
  }

  const onboard:OnboardPlayback={
    list:()=>library.entries,
    selected(id) {
      if (menu.mode !== 'lab' || id === labSelection || !library.get(id)) return
      labSelection = id
      host.repaint()
    },
    strategy,
    ensureDetails:id=>library.ensureDetails(id),
    detail(id) {
      const entry=library.get(id)
      return entry ? {entry,check:library.check(id,menu.state),strategy:strategy(),details:library.detail(id)} : undefined
    },
    start:(id)=>previewEntry(id,strategy(),true),
    run,toggle,skipWait:step=>skipWait(step-1),cancel:close,exit:close,importFile:()=>inputs.pick(),
  }

  // Both rooms project the same application, including during a timed wait.
  function readout(force = true) {
    const now = performance.now()
    const snapshot = run()
    if (!snapshot) return
    // A preview parked at the start or an inspection seek is not an operator
    // pause. A bad file is not a hardware fault. Keep any recorded indication.
    const status = snapshot.status
    const mode = status === 'failed' ? undefined :
      status === 'paused' && !operatorPause ? (snapshot.elapsedMs > 0 ? 'running' : undefined) : status
    const request = snapshot.intervention
    const attention = request?.kind === 'fill' || request?.kind === 'empty' ? request.moduleId : undefined
    preview?.setIndicatorMode(mode, attention)
    if (snapshot.intervention?.kind === 'pause') {
      if (noteTimer === undefined) noteTimer = setTimeout(() => {
        noteTimer = undefined
        if (preview && !loading) readout()
      }, Math.max(32, 1001 - snapshot.intervention.waitedMs % 1000))
    } else if (noteTimer !== undefined) stopNoteTimer()
    if (force || lastStatus !== snapshot.status || now >= screenAt) {
      machine.screen.refreshProtocol()
      lastStatus = snapshot.status
      screenAt = now + 250
    }
  }

  function paint(reason:FrameReason='refresh',fromMs?:number) {
    if (!preview || loading) return
    const {clock} = preview
    try {
      preview.apply(clock.time)
    } catch (e) {
      clock.pause()
      error = '#' + (clock.index + 1) + ' · ' + explain(e)
    }
    if(screenPrompt() && reason==='tick' && preview.clock.index!==clock.indexAt(fromMs??clock.time)) {
      toolsOpen=reporting=false
      preview.browser.close()
      inputs.blur()
    }
    readout(reason!=='tick'||preview.clock.index!==preview.clock.indexAt(fromMs??preview.clock.time))
    presentation.publish(error?'error':reason,fromMs)
    host.redraw()
  }

  function tick(now: number) {
    const clock = preview?.clock
    if (!clock?.playing || loading) return
    const i = clock.index
    const fromMs=clock.time
    clock.tick(now)
    const wrap = clock.reversed ? clock.time>fromMs : clock.time<fromMs
    paint(wrap?'seek':'tick',fromMs)
    if (!clock.playing || i !== clock.index || now >= repaintAt) {
      host.repaint()
      repaintAt = now + 65
    }
  }
  function toggle() {
    const clock = preview?.clock
    if (!clock || loading || error) return
    scrubbing = false
    operatorPause = clock.playing
    if (clock.playing) {clock.pause();readout();presentation.publish('pause')}
    else { clock.play(); paint('play') }
    host.repaint()
  }
  function suspendForScrub() {
    if (!preview || loading || error) return
    scrubbing = true
    preview.clock.pause()
    presentation.publish('pause')
  }
  function finishScrub(resume: boolean) {
    if (!scrubbing) return
    scrubbing = false
    if (!preview || loading || error) return
    if (resume && !preview.clock.atLimit) toggle()
    else {
      operatorPause = !resume
      readout()
      presentation.publish('seek')
      host.repaint()
    }
  }
  function skipWait(step:number) {
    if(!preview || (!controlsVisible && !screenPrompt()) || loading || error || preview.clock.index!==step)return
    if(!preview.clock.skipWait())return
    tooltip=undefined
    paint('seek')
    host.repaint()
  }
  function seek(fraction: number, showTime = false) {
    if (!preview || loading || error) return
    const {clock} = preview
    clock.seek(fraction * clock.duration)
    tooltip=showTime?clock.time:undefined
    paint('seek')
    host.repaint()
  }
  function step(d: -1|1) {
    if (!preview || loading || error) return
    preview.clock.step(d)
    paint('seek')
    host.repaint()
  }
  function browse(lane?: Lane, group?: Marker) {
    if (!preview || loading) return
    reporting=false
    toolsOpen=false
    const {browser,clock}=preview
    inputs.blur()
    tooltip=undefined
    if (lane) {
      showControls(true)
      browser.show(lane,clock.time,group)
      inputs.query=browser.query
    } else browser.close()
    host.repaint()
  }
  function showReport(value:boolean) {
    if(!preview || loading)return
    if(value){
      toolsOpen=false
      showControls(true)
      inputs.blur()
      tooltip=undefined
      preview.browser.close()
      preview.report??=replayReport(preview.movie,preview.browser.index)
    }
    reporting=value
    host.repaint()
  }
  function reportRows(query:string) {
    if(!preview || loading)return
    browse('commands')
    inputs.query=query
    preview.browser.filter(query)
    host.repaint()
  }
  function exportReport() {
    if(!preview || loading || !preview.report)return
    saveReport(preview.report,error)
  }
  function find() {
    if (!preview || loading) return
    if (!preview.browser.open) browse('commands')
    inputs.find()
    host.repaint()
  }
  function clearFind() {
    if (!preview || loading) return
    inputs.query=''
    preview.browser.filter('')
    host.repaint()
  }
  function scroll(rows:number) {
    if (!preview?.browser.open || loading) return
    preview.browser.scroll(rows)
    host.repaint()
  }
  function jump(at:number, dismiss=false) {
    if (!preview || loading || error) return
    reporting=false
    const {clock,browser}=preview
    // Keep the original timestamp. Dividing then multiplying by duration
    // can round a jump to the preceding frame at a shared boundary.
    clock.pause()
    clock.seek(at)
    tooltip=undefined
    inputs.blur()
    if (dismiss) browser.close()
    paint('seek')
    host.repaint()
  }
  function adjacent(lane:Lane,d:-1|1) {
    if (!preview) return
    const target=preview.browser.index.adjacent(lane,preview.clock.time,d)
    if (target) jump(target.at)
  }
  function hint(fraction?:number) {
    if (!preview || loading) return
    const next = fraction===undefined ? undefined : fraction*preview.clock.duration
    if (tooltip===next) return
    tooltip=next
    host.repaint()
  }
  function showTools(value:boolean){
    if(!preview||loading)return
    if(value)browse()
    toolsOpen=value
    host.repaint()
  }
  function reverse() {
    if (!preview || loading || error)return
    const {clock}=preview
    clock.setReverse(!clock.reversed)
    readout()
    presentation.publish('rate')
    host.repaint()
  }
  function mark(which:'A'|'B'|'clear'){
    if(!preview||loading||error)return
    const {clock}=preview
    if(which==='B'){
      if(pointA===undefined||!clock.setLoop(pointA,clock.time))return
      pointA=undefined
    }else{
      clock.setLoop()
      pointA=which==='A'?clock.time:undefined
    }
    readout()
    presentation.publish('rate')
    host.repaint()
  }
  function windowMs(){
    const clock=preview!.clock
    const span=clock.duration/magnification
    if(clock.time<startMs || clock.time>startMs+span){
      startMs=Math.max(0,Math.min(clock.time-span/2,clock.duration-span))
    }
    return {from:startMs,to:Math.min(clock.duration,startMs+span)}
  }
  function zoom(direction:-1|1) {
    if(!preview||loading)return
    const {clock}=preview
    magnification=Math.min(32,Math.max(1,magnification*2**direction))
    const span=clock.duration/magnification
    startMs=Math.max(0,Math.min(clock.time-span/2,clock.duration-span))
    tooltip=undefined
    host.repaint()
  }
  const rates: readonly number[] = [0.25,0.5,1,2,4,8]
  function speed(rate?: number) {
    if (!preview || loading) return
    if (rate !== undefined && !rates.includes(rate)) return
    preview.clock.setSpeed(rate ?? rates[(rates.indexOf(preview.clock.speed)+1)%rates.length])
    presentation.publish('rate')
    host.repaint()
  }
  return {
    get labSelection() { return labSelection },
    rates, library, onboard, showLibrary, previewEntry, repaint:host.repaint,
    skipWait, mark, reverse, zoom, windowMs, showTools, suspendForScrub, finishScrub,
    get magnification(){return magnification},
    get pointA(){return pointA??preview?.clock.loop?.start},
    get toolsOpen(){return toolsOpen},
    get compact(){return compact},
    collapse(){compact=!compact;toolsOpen=false;host.repaint()},
    get catalog(){return catalog},
    get observation(){return preview&&(controlsVisible||menu.mode==='replay')?'director':menu.environment==='show'?'orbit':'operator'},
    get prompt(){return screenPrompt()},
    get controlsVisible(){return controlsVisible || !!catalog || !!screenPrompt() || (scrubbing && menu.mode==='replay')},
    showControls,
    get active() { return !!preview || loading || stage.occupied },
    get loading() { return loading },
    get error() { return error },
    presentation:presentation.port,
    get query(){return preview?.query},
    get current() { return preview },
    get report() {return reporting?preview?.report:undefined},
    refreshDisplay(){if(preview && !loading){paint();host.repaint()}},
    showReport,reportRows,exportReport,
    get tooltip() { return tooltip },
    get searching() { return inputs.searching },
    browse,find,clearFind,scroll,jump,adjacent,hint,
    canOpen, pick() { if (canOpen()) inputs.pick() }, open, close, tick, toggle, seek, step, speed,
  }
}
export type FilePlayback = ReturnType<typeof filePlayback>
