import { replayPresentation,type FrameReason } from './observers.ts'
import { replayQuery, type ReplayQuery } from './query.ts'
import { t } from '../../i18n.ts'
import { makeRecording, type Recording } from './timeline.ts'
import { fileControls, readJSON, saveReport } from './fileControls.ts'
import { replayStage, type StageHost, type Projection } from './stage.ts'
import { PlaybackClock } from './clock.ts'
import { replayReport, type ReplayReport } from './report.ts'
import { timelineBrowser, type Lane, type Marker } from '../timeline/navigation.ts'

type Host = StageHost & {
  canvas:HTMLCanvasElement
  available(): boolean
  prepare(): void
  controls(show:boolean):void
  resume(): void
  refresh(): void
  redraw(): void
  notify(message:string): void
  repaint(): void
}

type Preview = {
  report?: ReplayReport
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
  let loading = false
  let error = ''
  let repaintAt = -Infinity
  let oldZones = false
  let tooltip:number|undefined
  const stage=replayStage(host,release)
  const presentation=replayPresentation(()=>preview,host.redraw)
  const inputs=fileControls(canvas,{
    open,notify:message=>host.notify(message),
    hidden(){if(preview?.clock.playing)toggle()},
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

  function showControls(show:boolean){
    if(!preview||loading||show===controlsVisible)return
    controlsVisible=show
    if(!show){
      reporting=false
      inputs.blur()
      preview.browser.close()
      tooltip=undefined
    }
    host.controls(show)
    host.refresh()
  }

  function release() {
    controlsVisible=false
    reporting=false
    inputs.blur()
    tooltip = undefined
    presentation.publish('exit')
    preview?.dispose()
    machine.screen.showReplay()
    preview = undefined
  }

  async function restore() {
    await stage.restore()
    menu.busy = false
    menu.zones = oldZones
    error = ''
    host.resume()
    host.redraw()
  }

  async function close() {
    if (loading || (!preview&&!stage.occupied)) return
    loading = true
    preview?.clock.pause()
    try {
      await restore()
    } catch {
      controlsVisible=true
      error = t('装配恢复失败，请重试退出', 'Restore failed. Close again to retry.')
    } finally {
      loading = false
      host.refresh()
    }
  }

  const canOpen=()=>!loading&&!preview&&!stage.occupied&&!menu.busy&&host.available()
  const explain = (e: unknown) => e instanceof Error ? e.message : t('回放失败','Playback failed')

  async function open(file: File) {
    if (!canOpen()) {
      host.notify(t('请先结束当前操作','Finish the current action first'))
      return
    }
    loading = true
    controlsVisible=menu.environment==='show'
    menu.busy = true
    menu.message = ''
    oldZones = menu.zones
    menu.zones = false
    host.prepare()
    host.refresh()
    try {
      const movie=makeRecording(await readJSON(file),file.name)
      const clock=new PlaybackClock(movie),browser=timelineBrowser(movie)
      const projection=await stage.mount(movie)
      preview={movie,clock,browser,...projection,query:replayQuery(movie,()=>clock.time,browser.index)}
      readout(preview)
      host.redraw()
      inputs.ready(movie.title)
      presentation.publish('mount')
    } catch (e) {
      try {
        await restore()
        host.notify(explain(e))
      } catch {
        error = t('装配恢复失败，请重试退出', 'Restore failed. Close again to retry.')
      }
    } finally {
      loading = false
      host.refresh()
    }
  }

  function readout({query, clock}: Preview) {
    const action=query.getCurrentAction()
    machine.screen.showReplay({
      title: query.title,
      step: action.step + ' / ' + query.totalSteps,
      action: action.kind,
      percent: Math.floor(clock.time / query.durationMs * 100),
      stopped: !!(action.issue || error),
    })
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
    readout(preview)
    presentation.publish(error?'error':reason,fromMs)
    host.redraw()
  }

  function tick(now: number) {
    const clock = preview?.clock
    if (!clock?.playing || loading) return
    const i = clock.index
    const fromMs=clock.time
    clock.tick(now)
    paint('tick',fromMs)
    if (!clock.playing || i !== clock.index || now >= repaintAt) {
      host.repaint()
      repaintAt = now + 65
    }
  }
  function toggle() {
    const clock = preview?.clock
    if (!clock || loading || error) return
    if (clock.playing) {clock.pause();presentation.publish('pause')}
    else { clock.play(); paint('play') }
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
  function speed() {
    if (!preview || loading) return
    const rates = [0.25,0.5,1,2,4,8]
    preview.clock.setSpeed(rates[(rates.indexOf(preview.clock.speed)+1)%rates.length])
    presentation.publish('rate')
    host.repaint()
  }
  return {
    get controlsVisible(){return controlsVisible},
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
