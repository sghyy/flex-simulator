import { t } from '../../i18n.ts'
import type { Bench } from '../../world/bench.ts'
import type { Menu } from '../../ui/hud.ts'
import type { PlaybackMachine } from './types.ts'
import { makeRecording, type Recording } from './timeline.ts'
import { PlaybackClock } from './clock.ts'
import { createMotionView } from './motion.ts'
import { createLayoutView } from './layout.ts'
import { createModuleView } from './modules.ts'

type Host = {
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

type Preview = { movie: Recording; clock: PlaybackClock; apply(ms: number): void; dispose(): void }

export function filePlayback(host: Host) {
  const { menu, machine, bench, canvas } = host
  let preview: Preview | undefined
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

  function release() {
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
      apply()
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
      const layoutView = await createLayoutView(machine, layout)
      const clean = [() => layoutView.dispose()]
      try {
        const motion = createMotionView(machine, layout, movie.motion)
        clean.unshift(() => motion.dispose())
        const mods = createModuleView(machine, layout, movie.modules, host.lights)
        clean.unshift(() => mods.dispose())
        const view = {
          movie, clock: new PlaybackClock(movie),
          apply(ms: number) {
            motion.apply(ms)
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
  function seek(fraction: number) {
    if (!preview || loading || error) return
    const {clock} = preview
    clock.seek(fraction * clock.duration)
    paint()
    host.repaint()
  }
  function step(d: -1|1) {
    if (!preview || loading || error) return
    preview.clock.step(d)
    paint()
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
    canOpen, pick() { if (canOpen()) input.click() }, open, close, tick, toggle, seek, step, speed,
  }
}
export type FilePlayback = ReturnType<typeof filePlayback>
