import { catalogue, details, setup, type DetailTab } from './onboardCatalog.ts'
import type { OnboardPlayback, OnboardRun } from './onboardPort.ts'
import { result, running, type RunResult } from './onboardRun.ts'
import { painter, BLUE, WHITE } from './protocolPaint.ts'
import type { DeckBrowse } from './protocolPlacements.ts'

type Dialog = 'stop' | 'error' | 'unavailable'
type Page = 'list' | 'detail' | 'setup'

// A new request can replace a previous one without the run status ever changing.
function requestKey(run?: OnboardRun) {
  if (run?.delay?.skippable) return run.step + '/timer'
  const req = run?.intervention
  return req && run?.status === 'waiting' ? req.step + '/' + req.kind : undefined
}

/** Local navigation only. The player owns time, equipment, commands and action availability. */
export function createOnboardReplay(
  ctx: CanvasRenderingContext2D,
  port: OnboardPlayback,
  refresh: () => void,
  navigate: (target: 'home' | 'protocols') => void,
) {
  let page: Page = 'list'
  let id: string | undefined
  let tab: DetailTab = 'summary'
  let sort = 1
  let selection = 0
  let hasDetails = false
  let offset = 0, limit = 0, dialogOffset = 0
  let slide = 0
  let dialog: Dialog | undefined
  let pending: 'start' | 'cancel' | 'exit' | undefined
  let canceled: RunResult | undefined
  let lastId: string | undefined
  let lastStatus: RunResult['status'] | undefined
  let lastRequest: string | undefined
  let summary = false
  let returning = false
  let rowIds: string[] = []
  let view: DeckBrowse = { map: false, confirmed: false }
  let listOffset = 0, stackOffset = 0
  let transferTimer: ReturnType<typeof setTimeout> | undefined
  function stopTransfer() {
    if (transferTimer !== undefined) clearTimeout(transferTimer)
    transferTimer = undefined
  }
  // Refresh only the visible move illustration. The observer time from the
  // current intervention drives it, independently of the paused device clock.
  function updateTransfer(live?: OnboardRun) {
    if (live?.status !== 'waiting' || live.intervention?.kind !== 'move' || pending || dialog ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) {
      stopTransfer()
    } else if (transferTimer === undefined) {
      transferTimer = setTimeout(() => {
        transferTimer = undefined
        refresh()
      }, 50)
    }
  }

  function moveTo(next: Page) {
    page = next
    dialog = undefined
    offset = limit = 0
  }

  function reset() {
    view = { map: false, confirmed: false }
    id = undefined
    selection++
    hasDetails = false
    returning = false
    moveTo('list')
  }

  function select(next: string) {
    view = { map: false, confirmed: false }
    navigate('protocols')
    id = next
    port.selected?.(next)
    const version = ++selection
    tab = 'summary'
    moveTo('detail')
    void port.ensureDetails?.(next).then(
      () => { if (selection === version) refresh() },
      () => {
        if (selection !== version || pending || canceled || port.run()) return
        dialog = 'unavailable'
        refresh()
      },
    )
  }

  function selectSlide(n: number) {
    slide = Math.max(0, Math.min(2, n))
    offset = limit = 0
  }

  // A pointer may arrive after a seek or a switch in the outer player but
  // before the LCD is painted. Never apply an old operation to that new state.
  function stillDisplayed() {
    const now = port.run()
    if (!now) return !!canceled && canceled.id === lastId && lastStatus === 'canceled'
    return now.id === lastId && now.status === lastStatus && requestKey(now) === lastRequest
  }

  async function submit(op: NonNullable<typeof pending>, task: () => Promise<boolean>, done?: () => void) {
    if (pending) return
    pending = op
    dialog = undefined
    try {
      if (await task()) done?.()
      else dialog = 'unavailable'
    } catch {
      dialog = 'unavailable'
    } finally {
      pending = undefined
      refresh()
    }
  }

  function leave(v: RunResult, again: boolean) {
    if (!stillDisplayed()) return
    const done = () => {
      canceled = undefined
      if (again) {
        select(v.id)
        moveTo('setup')
      } else navigate('home')
    }
    if (canceled) done()
    else void submit('exit', () => port.exit(), done)
  }

  function draw(zh: boolean) {
    // A dismissible prompt owns the touch surface but keeps the page beneath it in place.
    const content = painter(ctx, zh, offset)
    if (!dialog) dialogOffset = 0
    const p = dialog ? painter(ctx, zh, dialogOffset) : content
    const { t } = p
    function finish(v?: RunResult) {
      const close = () => { dialog = undefined }
      if (pending) {
        p.hits.length = 0
        p.box(0, 0, 1024, 600, WHITE, 0)
        p.label(pending === 'start' ? t('Preparing run…', '正在准备运行…') : t('Ending run…', '正在结束运行…'),
          512, 300, 32, BLUE, 600, 944, 'center')
      } else if (dialog === 'stop' && v) {
        p.dialog(t('Cancel run?', '取消运行？'),
          t('The run will stop and your original configuration will be restored.', '将结束当前运行并恢复原配置。'),
          close, () => {
            if (!stillDisplayed()) return
            const { id, title, elapsedMs, step, total } = v
            void submit('cancel', () => port.cancel(), () => {
              canceled = { id, title, elapsedMs, step, total, status: 'canceled' }
            })
          }, t('Cancel run', '取消运行'), true)
      } else if (dialog === 'error' && v) {
        p.dialog(t('Error details', '错误详情'), v.issue?.slice(0, 2000) || t('Run failed', '运行失败'), close)
      } else if (dialog === 'unavailable') {
        p.dialog(t('Action unavailable', '操作不可用'),
          t('Check the current protocol and hardware, then try again.', '请检查当前协议和硬件配置后重试。'), close)
      }
      limit = p.limit
      if (dialog) dialogOffset = Math.min(dialogOffset, limit)
      else offset = Math.min(offset, limit)
      return p.hits
    }
    return { p: content, finish }
  }

  function paintRun(zh: boolean) {
    const live = port.run()
    if (live) canceled = undefined
    const v = live ?? canceled
    const request = requestKey(live)
    if (lastId !== v?.id || lastStatus !== v?.status || request !== lastRequest) {
      // An external seek can leave a result page or enter one without a device tap.
      if (lastId !== v?.id || !v || v.status === 'completed' || v.status === 'failed' || v.status === 'canceled') {
        selectSlide(0)
      }
      summary = false
      if (dialog !== 'unavailable') dialog = undefined
      lastId = v?.id
      lastStatus = v?.status
      if (lastRequest !== request) offset = limit = 0
      lastRequest = request
    }
    updateTransfer(live)
    if (!v && !pending) return
    const { p, finish } = draw(zh)
    p.box(0, 0, 1024, 600, WHITE, 0)
    if (!v || pending) return finish(v)
    if (!live || v.status === 'completed' || v.status === 'failed') {
      result(p, v, {
        done: () => { summary = true },
        dashboard: () => leave(v, false),
        again: () => leave(v, true),
        error: () => { dialog = 'error' },
      }, summary)
    } else {
      running(p, live, {
        slide: selectSlide,
        skip: port.skipWait && (() => { if (stillDisplayed()) port.skipWait?.(live.step) }),
        toggle: () => { if (stillDisplayed()) port.toggle() },
        stop: () => {
          if (!stillDisplayed()) return
          // An active run pauses before opening the confirmation. Dismissal leaves it paused.
          if (live.status === 'running') port.toggle()
          lastStatus = port.run()?.status
          dialog = 'stop'
        },
      }, slide)
    }
    return finish(v)
  }

  function paintCatalog(zh: boolean, recent: boolean, navigation: () => void, empty: () => void) {
    const selected = !recent && id ? port.detail(id) : undefined
    if (!selected && page !== 'list') reset()
    const { p, finish } = draw(zh)
    if (!selected || page === 'list') {
      navigation()
      const entries = port.list()
      const visible = recent ? entries.filter(row => row.lastUsed) : entries
      rowIds = visible.map(row => row.id)
      if (visible.length) catalogue(p, visible, sort, n => { sort = n; offset = 0 }, select, recent)
      else empty()
    } else {
      const { entry, check, details: info } = selected
      hasDetails = !!info
      const strategy = selected.strategy ?? port.strategy?.() ?? 'verify'
      const nav = {
        view,
        change: (next: Partial<DeckBrowse>) => {
          if ('map' in next) offset = 0
          if ('selected' in next) {
            if (!view.selected) { listOffset = offset; offset = 0 }
            else if (!next.selected) offset = listOffset
          }
          if ('liquid' in next) {
            if (!view.liquid) { stackOffset = offset; offset = 0 }
            else if (!next.liquid) offset = stackOffset
          }
          view = { ...view, ...next }
        },
        back: () => {
          if (page === 'setup') {
            returning = false
            tab = 'summary'
            moveTo('detail')
          } else if (returning) moveTo('setup')
          else reset()
        },
        setup: () => moveTo('setup'),
        tab: (next: DetailTab) => {
          if (page === 'setup') returning = true
          view = { confirmed: view.confirmed, map: next === 'placements' }
          tab = next
          moveTo('detail')
        },
        start: () => {
          const current = port.detail(entry.id)
          if (strategy !== (current?.strategy ?? port.strategy?.() ?? 'verify')) return
          if (!current || (strategy === 'verify' && !current.check.ready)) return
          void submit('start', () => port.start(entry.id))
        },
      }
      if (page === 'setup') setup(p, entry, check, nav, strategy, info)
      else details(p, entry, check, nav, tab, info, strategy)
    }
    return finish()
  }

  return {
    openSetup(next: string) {
      if (pending || lastStatus || canceled || port.run() || !port.detail(next)) return false
      select(next)
      moveTo('setup')
      return true
    },
    dispose: stopTransfer,
    reset,
    paintCatalog,
    paintRun,
    get active() { return !!(pending || lastStatus) },
    key() {
      // Tick/step changes do not invalidate a finger already moving toward a fixed control.
      if (pending || lastStatus) return [lastId, lastStatus, lastRequest, slide, summary, dialog, pending]
      return [id, page, tab, sort, id && port.strategy?.(), hasDetails, view.map, view.selected,
        view.liquid, view.confirmed, dialog, id ? undefined : rowIds]
    },
    scroll(delta: number) {
      const previous = dialog ? dialogOffset : offset
      const next = Math.max(0, Math.min(limit, previous + delta))
      if (dialog) dialogOffset = next
      else offset = next
      return previous !== next
    },
    swipe(dx: number) {
      if (pending || dialog || lastRequest || !Number.isFinite(dx) || !dx ||
        (lastStatus !== 'running' && lastStatus !== 'paused' && lastStatus !== 'waiting')) return
      selectSlide(slide + (dx < 0 ? 1 : -1))
      refresh()
    },
  }
}
