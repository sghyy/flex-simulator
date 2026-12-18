import type {
  ProtocolAction,
  ProtocolControls,
  ProtocolRecord,
  ProtocolView,
  ParameterValue,
} from '../runtime/protocolView.ts'
import { cardMenu, dashboard, details, mount, quickButton } from './protocolCatalog.ts'
import { type Dialog, painter, WHITE } from './protocolPaint.ts'
import { parameters, editor, preparing, progress, type SetupTab } from './protocolSetup.ts'
import { createCameraPages } from './cameraPages.ts'
import { createPanelPreferences } from './panelPreferences.ts'
import { createQuickPages } from './quickPages.ts'
import { catalogDialog, type DeviceDisplay } from './protocolOverlays.ts'
import { running, result } from './protocolRun.ts'

type Screen = 'list' | 'details' | 'parameters' | 'editor' | 'quick'
type Phase = ProtocolView['phase']
const live = (phase: Phase) => phase === 'running' || phase === 'paused' || phase === 'waiting'
const finished = (phase: Phase) => phase === 'completed' || phase === 'failed' || phase === 'stopped'

/** UI navigation only. The controller owns analysis, hardware checks, execution and records. */
export function createProtocolPage(
  ctx: CanvasRenderingContext2D, refresh: () => void, home: () => void, device?: DeviceDisplay,
) {
  let screen: Screen = 'list',
    tab = 0,
    sort = 1,
    slide = 0,
    summary = false
  let step: SetupTab | undefined, dialog: Dialog | undefined
  let parameter = '',
    digits = '',
    original = new Map<string, ParameterValue>()
  const confirmed = new Set<SetupTab>()
  let hasParameters = false
  let phase: Phase = 'idle',
    runId = '',
    offset = 0,
    limit = 0,
    savedOffset = 0,
    parameterOffset = 0
  let modalStamp = '',
    displayStamp = '',
    currentCommand = ''
  let pendingReturn: 'home' | 'again' | undefined
  let generation = 0
  let expanded = false, map = false, slot = '', layer = 0
  let checklistOffset = 0, stackOffset = 0, lastCameraPage = ''
  function newCamera() {
    const initial = device?.camera?.()
    const prefs = createPanelPreferences({
      camera: initial?.enabled ?? false, live: initial?.stream ?? false, recoveryImage: initial?.recovery ?? false,
    })
    const capture = device?.capture ?? (() => Promise.reject(new Error('No simulated view')))
    // Confirmed usage switches are read-only for this run. Image controls
    // still have their own temporary configuration and preview surface.
    const scoped = {
      get data() { return prefs.data },
      change: prefs.change.bind(prefs),
      toggle(id: Parameters<typeof prefs.toggle>[0]) {
        if (!confirmed.has('camera')) prefs.toggle(id)
      },
    }
    return { prefs, pages: createCameraPages(scoped, refresh, capture) }
  }
  const quick = createQuickPages()
  let camera = newCamera()

  function open(next?: Dialog) {
    if (!dialog && next) savedOffset = offset
    offset = next ? 0 : savedOffset
    dialog = next
  }
  function resetScroll() {
    dialog = undefined
    savedOffset = offset = limit = 0
  }
  function route(next: Screen) {
    if (screen !== 'details' || next !== 'details') expanded = false
    quick.reset()
    screen = next
    resetScroll()
    step = undefined
    parameter = ''
  }
  function showDetails(i = 0) {
    tab = i
    route('details')
  }
  function close() {
    generation++
    camera.pages.reset()
    route('list')
    phase = 'idle'
    runId = ''
    summary = false
    slide = tab = 0
    pendingReturn = undefined
    confirmed.clear()
  }
  function showSlide(i: number) {
    slide = i
    resetScroll()
  }
  function sync(v: ProtocolView) {
    const idChanged = v.runId !== runId
    if (idChanged || v.phase !== phase) {
      if (!live(v.phase) || !live(phase) || idChanged) {
        resetScroll()
        step = undefined
        if (!finished(v.phase) || idChanged) summary = false
        camera.pages.reset()
        if (v.phase === 'setup') {
          camera = newCamera()
          checklistOffset = stackOffset = 0
        }
        if (v.phase === 'setup' || v.phase === 'idle') confirmed.clear()
        if (live(v.phase)) slide = 0
      }
      phase = v.phase
      runId = v.runId
    }
    const current = v.steps[v.index]?.key ?? ''
    if (live(v.phase) && current !== currentCommand && !dialog) offset = 0
    currentCommand = current
    // Drop any outstanding hardware consent when the displayed checklist changes.
    const stamp =
      phase === 'setup' ? JSON.stringify([v.ready, v.hasTips, v.doorOpen, v.strategy, v.rows]) : ''
    if (phase === 'setup' && modalStamp !== stamp) {
      confirmed.clear()
      slot = ''
      if (dialog === 'liquidDetail' || dialog === 'offset') open()
      if (dialog === 'apply' || dialog === 'missing' || dialog === 'attachment') open()
    }
    modalStamp = stamp
    hasParameters = v.params.length !== 0
    displayStamp = JSON.stringify([v.id, v.pinned, v.busy, v.supported, v.params.map((r) => r.value)])
  }

  function startQuick() {
    if (!device?.pipettes().some(Boolean)) open('attach')
    else route('quick')
  }
  function paintCatalogDialog(p: ReturnType<typeof painter>, title: string) {
    if (dialog !== 'delete' && dialog !== 'attach' && dialog !== 'exitQuick') return
    catalogDialog(p, title, dialog, () => open(), () => {
      if (dialog === 'attach') {
        open()
        device?.instruments()
      } else if (dialog === 'exitQuick') route('list')
    })
  }

  function paint(bound: ProtocolControls | undefined, zh: boolean, navigate: (locked?: boolean) => void) {
    if (!bound) {
      const p = painter(ctx, zh, offset)
      if (screen === 'quick') quick.paint(p, () => open('exitQuick'), device?.pipettes() ?? [])
      else {
        navigate(!!dialog)
        quickButton(p, startQuick)
      }
      paintCatalogDialog(p, '')
      limit = p.limit
      offset = Math.min(limit, offset)
      return p.hits
    }
    const controls = bound
    const v = controls.read()
    sync(v)
    if (step === 'camera' && camera.pages.page !== lastCameraPage) {
      lastCameraPage = camera.pages.page
      offset = 0
    }
    const p = painter(ctx, zh, offset)
    const { t } = p
    const send = (action: ProtocolAction) => controls.act(action)
    const dismiss = () => open()
    const common = { send, open }
    function goParameters() {
      route('parameters')
      original = new Map(controls.read().params.map((row) => [row.key, row.value]))
    }
    function analyze() {
      if (!v.supported) {
        open('notice')
        return
      }
      resetScroll()
      send({ type: 'analyze' })
      if (controls.read().phase === 'idle' && controls.read().message) open('notice')
    }
    function start() {
      if (v.params.length) goParameters()
      else analyze()
    }
    function returnToDetails() {
      showDetails()
      for (const row of v.params) {
        const value = original.get(row.key)
        if (value !== undefined && value !== row.value) send({ type: 'set', key: row.key, value })
      }
    }
    function checkPlay(accepted?: 'missing' | 'attachment') {
      const latest = controls.read()
      if (latest.phase !== 'setup' || latest.busy) return
      if (latest.doorOpen) open('door')
      else if (!latest.ready || latest.hasTips) open('notice')
      else if (!accepted && !confirmed.has('labware')) open('missing')
      else if (accepted !== 'attachment' && latest.rows.some((r) => r.part === 'shaker')) open('attachment')
      else {
        resetScroll()
        send({ type: 'play' })
        if (controls.read().phase === 'setup' && controls.read().message) open('notice')
      }
    }
    function leave(to: 'home' | 'again') {
      if (controls.read().hasTips) {
        pendingReturn = to
        open('tips')
        return
      }
      pendingReturn = undefined
      resetScroll()
      send({ type: to === 'home' ? 'dashboard' : 'again' })
      if (controls.read().phase !== 'idle') {
        open('notice')
        return
      }
      if (to === 'home') {
        close()
        home()
      } else goParameters()
    }
    const catalog = {
      ...common,
      back: () => route('list'),
      details: showDetails,
      expanded,
      toggleTitle: () => { expanded = !expanded },
      quick: startQuick,
      start,
      sort: (i: number) => {
        sort = i
      },
    }
    function setupPage(next?: SetupTab) {
      if (next) checklistOffset = offset
      resetScroll()
      if (!next) offset = checklistOffset
      camera.pages.reset()
      step = next
      map = next === 'labware'
      slot = ''
      layer = 0
    }
    function confirmStep(next: SetupTab) {
      confirmed.add(next)
      setupPage()
    }
    const setup: Parameters<typeof preparing>[2] = {
      ...common,
      confirmed,
      analyze,
      back: () => (v.params.some((r) => original.get(r.key) !== r.value) ? open('discard') : showDetails()),
      step: setupPage,
      confirm: confirmStep,
      map, slot, layer,
      toggleMap: () => {
        map = !map
        resetScroll()
      },
      selectSlot: (next) => {
        if (next) stackOffset = offset
        resetScroll()
        if (!next) offset = stackOffset
        slot = next
        layer = 0
      },
      selectLayer: i => { layer = i },
      cameraEnabled: camera.prefs.data.camera,
      camera: (view) => {
        camera.pages.paint(view, () => setupPage(), {
          confirmed: confirmed.has('camera'), confirm: () => confirmStep('camera'),
        })
      },
      start: () => checkPlay(),
      select: (row) => {
        parameterOffset = offset
        route('editor')
        parameter = row.key
        digits = String(row.value)
      },
    }
    const run = {
      ...common,
      slide: showSlide,
      again: () => leave('again'),
      dashboard: () => leave('home'),
      done: () => {
        summary = true
        resetScroll()
      },
    }
    p.box(0, 0, 1024, 600, WHITE, 0)
    if (phase === 'analyzing') progress(p, t('Analyzing protocol', '正在分析协议'), v.title)
    else if (phase === 'stopping') progress(p, t('Canceling run', '正在取消运行'), v.title)
    else if (v.busy) progress(p, t('Preparing to run', '正在准备运行'), v.title)
    else if (phase === 'setup') preparing(p, v, setup, step)
    else if (live(phase)) running(p, v, run, slide)
    else if (finished(phase)) result(p, v, run, summary)
    else if (screen === 'list') {
      navigate(!!dialog)
      dashboard(p, v, catalog, sort)
    } else if (screen === 'quick') quick.paint(p, () => open('exitQuick'), device?.pipettes() ?? [])
    else if (screen === 'details') details(p, v, catalog, tab)
    else if (screen === 'parameters') parameters(p, v, setup)
    else {
      const row = v.params.find((r) => r.key === parameter)
      const back = () => {
        route('parameters')
        offset = parameterOffset
      }
      if (!row) {
        back()
        parameters(p, v, setup)
      } else
        editor(
          p,
          row,
          digits,
          (s) => {
            digits = s
          },
          back,
          (value) => {
            back()
            send({ type: 'set', key: row.key, value })
          },
        )
    }

    const confirm = (action: ProtocolAction) => () => {
      dismiss()
      send(action)
    }
    const d = p.dialog
    if (!v.busy)
      switch (dialog) {
        case 'delete':
        case 'attach':
        case 'exitQuick':
          paintCatalogDialog(p, v.title)
          break
        case 'readOnly':
          d(t('Parameters', '参数'), t('Start setup to customize parameter values.', '开始准备后可修改参数值。'), dismiss)
          break
        case 'instructions':
          d(t('Setup instructions', '装配说明'), t('Module reference', '模块参考资料') +
            '\nhttps://docs.opentrons.com/modules', dismiss)
          break
        case 'offset':
          d(t('Labware offsets', '耗材偏移量'), t(
            'The simulated deck uses nominal positions. No measured offsets are available.',
            '模拟甲板使用模型标称位置。当前没有可应用的实测偏移量。',
          ), dismiss, () => confirmStep('offsets'), t('Use nominal positions', '使用标称位置'))
          break
        case 'liquidDetail':
          d(t('Protocol liquids', '协议液体列表'), [
            t('No per-well layout is available in this preview.', '本预览未提供逐孔分布。'), ...v.liquids,
          ].join('\n'), dismiss)
          break
        case 'menu':
          cardMenu(p, v, catalog)
          break
        case 'reset':
          d(
            t('Restore default values?', '恢复默认值？'),
            t('Your changes to these parameters will be lost.', '当前修改的参数将被重置。'),
            dismiss,
            confirm({ type: 'reset' }),
            t('Restore', '恢复'),
          )
          break
        case 'discard':
          d(
            t('Discard changes?', '放弃修改？'),
            t('Return to protocol details without saving these values?', '是否放弃修改并返回协议详情？'),
            dismiss,
            returnToDetails,
            t('Discard', '放弃'),
            true,
          )
          break
        case 'exit':
          d(
            t('Cancel setup?', '取消准备？'),
            t('Leave setup and return to protocol details.', '退出准备并返回协议详情。'),
            dismiss,
            () => {
              showDetails()
              send({ type: 'exitSetup' })
            },
            t('Cancel setup', '取消准备'),
            true,
          )
          break
        case 'apply': {
          const changes = v.rows
            .filter((r) => !r.match)
            .map((r) => mount(r.slot, t) + '   ' + (r.actual || '—') + ' → ' + (r.label || '—'))
          d(
            t('Apply simulated setup?', '应用模拟配置？'),
            [
              t('Replace the virtual configuration for this run.', '按本次运行需求替换虚拟设备配置。'),
              ...changes,
            ].join('\n'),
            dismiss,
            confirm({ type: 'apply' }),
            t('Apply setup', '应用配置'),
          )
          break
        }
        case 'missing':
          d(
            t('Start run without confirmation?', '尚未确认，仍要运行？'),
            t(
              'Labware and liquids have not been confirmed. Continue with this simulation?',
              '还未确认耗材和液体。是否继续本次模拟？',
            ),
            dismiss,
            () => checkPlay('missing'),
            t('Continue', '继续'),
          )
          break
        case 'attachment':
          d(
            t('Confirm Heater-Shaker', '确认加热振荡模块'),
            t(
              'Confirm the virtual Heater-Shaker attachment before starting this run.',
              '开始运行前请确认模拟设备上的加热振荡模块已安装。',
            ),
            dismiss,
            () => checkPlay('attachment'),
            t('Start run', '开始运行'),
          )
          break
        case 'door':
          d(
            t('Door open', '前窗已打开'),
            t('Close the robot door to continue.', '请关闭设备前窗后继续。'),
            dismiss,
          )
          break
        case 'notice':
          d(
            phase === 'idle'
              ? t('Protocol analysis', '协议分析')
              : live(phase)
                ? t('Run message', '运行提示')
                : t('Run setup', '运行准备'),
            v.message || t('Review the current configuration.', '请检查当前配置。'),
            dismiss,
            phase === 'setup' && !v.hasTips ? confirm({ type: 'check' }) : undefined,
            t('Check again', '重新检查'),
          )
          break
        case 'stop':
          d(
            t('Are you sure you want to cancel?', '确定要取消运行吗？'),
            t(
              'You cannot resume a canceled run. Completed actions will not be undone.',
              '取消后无法恢复本次运行，已完成的动作将保留。',
            ),
            dismiss,
            confirm({ type: 'stop' }),
            t('Cancel run', '取消运行'),
            true,
          )
          break
        case 'error':
          d(
            t('Error details', '错误详情'),
            v.history.find((h) => h.runId === v.runId)?.error || v.message || t('Run failed', '运行失败'),
            dismiss,
          )
          break
        case 'tips':
          d(
            t('Reset tips?', '重置吸头？'),
            t(
              'Clear attached tips and reset used tips in this simulation.',
              '清理模拟设备上挂载的吸头并重置已用吸头。',
            ),
            () => {
              pendingReturn = undefined
              dismiss()
            },
            () => {
              const to = pendingReturn
              pendingReturn = undefined
              dismiss()
              const owner = generation
              const cleared = send({ type: 'clearTips' })
              if (!to) return
              const complete = () => {
                const current = controls.read()
                if (
                  owner !== generation ||
                  current.runId !== v.runId ||
                  !finished(current.phase) ||
                  current.hasTips ||
                  current.busy ||
                  !summary
                )
                  return
                leave(to)
                refresh()
              }
              // The controller can animate a release before it is safe to leave the summary.
              if (controls.read().busy) void Promise.resolve(cleared).then(complete)
              else complete()
            },
            t('Reset tips', '重置吸头'),
          )
          break
      }
    limit = p.limit
    offset = Math.min(limit, offset)
    return p.hits
  }

  return {
    paint,
    close,
    openRecord(_record: ProtocolRecord) {
      showDetails()
    },
    get key() {
      return JSON.stringify([
        screen,
        tab,
        sort,
        parameter,
        digits,
        step,
        dialog,
        phase,
        runId,
        slide,
        summary,
        displayStamp,
        phase === 'setup' ? modalStamp : '',
        screen === 'details' && expanded,
        screen === 'quick' ? quick.key : undefined,
        step === 'labware' || step === 'modules' ? [map, slot, layer] : undefined,
        step === 'camera' ? [camera.pages.page, camera.prefs.data] : undefined,
      ])
    },
    scroll(dy: number) {
      if (!Number.isFinite(dy)) return false
      const next = Math.max(0, Math.min(limit, offset + dy))
      if (next === offset) return false
      offset = next
      return true
    },
    swipe(dx: number) {
      if (dialog || !Number.isFinite(dx) || !dx) return false
      const move = dx < 0 ? 1 : -1
      if (live(phase)) {
        if (slide + move < 0 || slide + move > 2) return false
        showSlide(slide + move)
        return true
      }
      if (phase === 'idle' && screen === 'details' && tab + move >= 0 && tab + move <= 5) {
        showDetails(tab + move === 1 && !hasParameters ? tab + move * 2 : tab + move)
        return true
      }
      return false
    },
  }
}
