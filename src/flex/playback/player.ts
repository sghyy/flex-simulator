import { createLayoutView } from './layoutView.ts'
import { createModuleView } from './modulesView.ts'
import { createMotionView } from './motionView.ts'
import { t } from '../../i18n.ts'
import type { Bench } from '../../world/bench.ts'
import type { Menu } from '../../ui/hud.ts'
import type { PlaybackMachine } from './viewTypes.ts'
import { makeRecording, type Recording } from './timeline.ts'
import { PlaybackClock } from './clock.ts'
import { replayReport, type ReplayReport } from './report.ts'
import { timelineBrowser, type Lane, type Marker } from '../timeline/navigation.ts'

type Host = {
  general?: () => import('../../settings.ts').General
  menu: Menu
  machine: PlaybackMachine
  bench: Bench
  canvas: HTMLCanvasElement
  available(): boolean
  prepare(): void
  resume(): void
  refresh(): void
  redraw(): void
  notify(message: string): void
  repaint(): void
  lights(on: boolean): void
  chute(on: boolean): void
}

type Preview = {
  report?: ReplayReport
  movie: Recording
  clock: PlaybackClock
  browser: ReturnType<typeof timelineBrowser>
  apply(ms: number): void
  dispose(): void
}

export function filePlayback(host: Host) {
  const { menu, machine, bench, canvas } = host
  let preview: Preview | undefined
  let reporting=false
  let loading = false
  let error = ''
  let rollback: (() => Promise<void>) | undefined
  let repaintAt = -Infinity
  let oldZones = false
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.hidden = true
  input.id = 'analysis-file'
  document.body.append(input)

  // Only the input method needs a native field (IME, paste, phone keyboard).
  // All visible controls, text and list rows stay in the simulator HUD.
  let tooltip: number | undefined
  const search = document.createElement('input')
  search.type = 'search'
  search.id = 'replay-find'
  search.className = 'accessible'
  search.style.fontSize = '16px'
  search.autocomplete = 'off'
  search.spellcheck = false
  search.maxLength = 128
  search.tabIndex = -1
  search.addEventListener('input', () => {
    if (!preview?.browser.open) return
    preview.browser.filter(search.value)
    host.repaint()
  })
  search.addEventListener('keydown', e => {
    e.stopPropagation()
    if (e.isComposing) return
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault()
      const entry = preview?.browser.rows[0]
      if (entry && e.key === 'Enter') jump(entry.at, true)
      else search.blur()
    }
  })
  search.addEventListener('blur', () => { if (preview && !loading) host.repaint() })

  function release() {
    reporting=false
    search.remove()
    tooltip = undefined
    preview?.dispose()
    machine.screen.showReplay()
    preview = undefined
  }

  async function restore() {
    if (rollback) {
      await rollback()
      rollback = undefined
    }
    release()
    menu.busy = false
    menu.zones = oldZones
    error = ''
    host.resume()
    host.redraw()
  }

  async function close() {
    if (loading) return
    loading = true
    preview?.clock.pause()
    try {
      await restore()
    } catch {
      error = t('装配恢复失败，请重试退出', 'Restore failed. Close again to retry.')
    } finally {
      loading = false
      host.refresh()
    }
  }

  async function mount(movie: Recording) {
    const { layout } = movie
    const state = layout.assembly
    const prepared = await bench.prepare({ state, stock: menu.stock }, menu.environment)
    let committed = false
    try {
      const apply = await machine.prepareAssembly(state)
      if (!apply) throw Error(t('画面已切换，请重试','Scene changed. Try again.'))
      // Install the recovery path before any live nodes can be detached.
      rollback = async () => {
        const previous = await bench.prepare(menu, menu.environment)
        try {
          const restoreMachine = await machine.prepareAssembly(menu.state)
          if (!restoreMachine) throw Error('Assembly unavailable')
          release()
          restoreMachine()
          previous.commit()
        } catch (e) {
          previous.discard()
          throw e
        }
      }
      apply()
      const layoutView = await createLayoutView(machine, layout)
      const clean = [() => layoutView.dispose()]
      try {
        const motion = createMotionView(machine, layout, movie.motion,movie.liquidAt)
        clean.unshift(() => motion.dispose())
        const mods = createModuleView(machine, layout, movie.modules, host.lights)
        clean.unshift(() => mods.dispose())
        const view = {
          movie, clock: new PlaybackClock(movie), browser: timelineBrowser(movie),
          apply(ms: number) {
            const prefs=host.general?.()
            motion.apply(ms,prefs?.replayDiagnostics!==false && prefs?.replaySceneHints!==false,prefs?.liquidInspection)
            mods.apply(ms)
          },
          dispose() { for (const undo of clean) undo() },
        }
        view.apply(0)
        readout(view)
        prepared.commit()
        committed = true
        host.chute(/chute/i.test(state.D3?.part ?? ''))
        preview = view
      } catch (e) {
        for (const undo of clean) undo()
        throw e
      }
    } finally {
      if (!committed) prepared.discard()
    }
  }

  const canOpen = () => !loading && !preview && !rollback && !menu.busy && !menu.installation &&
    !menu.selected && !menu.tray && !menu.settingsPage && !menu.captured && !menu.wizard &&
    !menu.switching && host.available()
  const explain = (e: unknown) => e instanceof Error ? e.message : t('回放失败','Playback failed')

  async function open(file: File) {
    if (!canOpen()) {
      host.notify(t('请先结束当前操作','Finish the current action first'))
      return
    }
    loading = true
    menu.busy = true
    menu.message = ''
    oldZones = menu.zones
    menu.zones = false
    host.prepare()
    host.refresh()
    try {
      const text = await file.text()
      let source: unknown
      try {
        source = JSON.parse(text.replace(/^\uFEFF/, ''))
      } catch {
        throw Error(t('无法读取 JSON 文件','Could not read JSON'))
      }
      const movie = makeRecording(source, file.name)
      await mount(movie)
      host.redraw()
      document.getElementById('hint')!.textContent = t('回放就绪 · ', 'Ready to replay · ') + movie.title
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

  function readout({movie, clock}: Preview) {
    machine.screen.showReplay({
      title: movie.title,
      step: (clock.index + 1) + ' / ' + movie.count,
      action: clock.cue.command.commandType,
      percent: Math.floor(clock.time / movie.duration * 100),
      stopped: !!(clock.cue.issue || error),
    })
  }

  function paint() {
    if (!preview || loading) return
    const {clock} = preview
    try {
      preview.apply(clock.time)
    } catch (e) {
      clock.pause()
      error = '#' + (clock.index + 1) + ' · ' + explain(e)
    }
    readout(preview)
    host.redraw()
  }

  function tick(now: number) {
    const clock = preview?.clock
    if (!clock?.playing || loading) return
    const i = clock.index
    clock.tick(now)
    paint()
    if (!clock.playing || i !== clock.index || now >= repaintAt) {
      host.repaint()
      repaintAt = now + 65
    }
  }
  function toggle() {
    const clock = preview?.clock
    if (!clock || loading || error) return
    if (clock.playing) clock.pause()
    else { clock.play(); paint() }
    host.repaint()
  }
  function seek(fraction: number, showTime = false) {
    if (!preview || loading || error) return
    const {clock} = preview
    clock.seek(fraction * clock.duration)
    tooltip=showTime?clock.time:undefined
    paint()
    host.repaint()
  }
  function step(d: -1|1) {
    if (!preview || loading || error) return
    preview.clock.step(d)
    paint()
    host.repaint()
  }
  function browse(lane?: Lane, group?: Marker) {
    if (!preview || loading) return
    reporting=false
    const {browser,clock}=preview
    search.remove()
    tooltip=undefined
    if (lane) {
      browser.show(lane,clock.time,group)
      search.value=browser.query
    } else browser.close()
    host.repaint()
  }
  function showReport(value:boolean) {
    if(!preview || loading)return
    if(value){
      search.remove()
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
    search.value=query
    preview.browser.filter(query)
    host.repaint()
  }
  function exportReport() {
    if(!preview || loading || !preview.report)return
    const content=JSON.stringify({...preview.report,projectionError:error||undefined},null,2)
    const href=URL.createObjectURL(new Blob([content],{type:'application/json'}))
    const a=document.createElement('a')
    a.href=href
    a.download='Flex-Replay-Report.json'
    a.click()
    window.setTimeout(()=>URL.revokeObjectURL(href),1000)
  }
  function find() {
    if (!preview || loading) return
    if (!preview.browser.open) browse('commands')
    search.ariaLabel=t('搜索回放','Search replay')
    if (!search.isConnected) document.body.append(search)
    search.focus({preventScroll:true})
    search.select()
    host.repaint()
  }
  function clearFind() {
    if (!preview || loading) return
    search.value=''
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
    search.remove()
    if (dismiss) browser.close()
    paint()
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
    host.repaint()
  }
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    input.value = ''
    if (file) void open(file)
  })
  canvas.addEventListener('dragover', e => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
  })
  canvas.addEventListener('drop', e => {
    e.preventDefault()
    const files = e.dataTransfer?.files
    if (files?.length === 1) void open(files[0])
    else host.notify(t('请一次选择一份分析文件','Select one analysis file'))
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && preview?.clock.playing) toggle()
  })
  return {
    get active() { return !!preview || loading || !!rollback },
    get loading() { return loading },
    get error() { return error },
    get current() { return preview },
    get report() {return reporting?preview?.report:undefined},
    refreshDisplay(){if(preview && !loading){paint();host.repaint()}},
    showReport,reportRows,exportReport,
    get tooltip() { return tooltip },
    get searching() { return document.activeElement===search },
    browse,find,clearFind,scroll,jump,adjacent,hint,
    canOpen, pick() { if (canOpen()) input.click() }, open, close, tick, toggle, seek, step, speed,
  }
}
export type FilePlayback = ReturnType<typeof filePlayback>
