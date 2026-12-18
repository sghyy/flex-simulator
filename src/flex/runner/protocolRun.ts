import { runSequence,previewAnalysis } from '../commands/analysis.ts'
import type { Flex } from '../api/flex.ts'
import type { RunSession } from './runSession.ts'
import { hardwareRequirements } from '../runtime/runSetup.ts'
import {
  checkedAnalysis,
  compareSetup,
  defaultValues,
  stageLayout,
  projectedLayout,
  validValue,
  type Values,
  type ProtocolAnalysis,
  type ProtocolSource,
} from '../runtime/protocolCatalog.ts'
import type { ProtocolAction, ProtocolRecord, ProtocolView, RunOutcome } from '../runtime/protocolView.ts'

type Store = Pick<Storage, 'getItem' | 'setItem'>
type Host = {
  zh?: () => boolean
  strategy?: () => ProtocolView['strategy']
  refresh?: () => void
  refreshModels?: () => void
  clearAttachedTips?: () => Promise<void>
  canUndo?: () => boolean
  undo?: () => Promise<boolean>
  storage?: Store
  tab?: Store
  frame?: () => Promise<void>
}
const outcomes = ['completed', 'failed', 'stopped']
const validRecord = (r: ProtocolRecord, title: string) =>
  r &&
  typeof r.runId === 'string' &&
  r.title === title &&
  outcomes.includes(r.result) &&
  [r.startedAt, r.endedAt, r.elapsedMs, r.completed, r.total].every((n) => Number.isFinite(n) && n >= 0) &&
  r.completed <= r.total &&
  (r.error === undefined || typeof r.error === 'string')
function load(key: string, store?: Store) {
  try {
    return JSON.parse(store?.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
function save(key: string, store: Store | undefined, data: unknown) {
  try {
    store?.setItem(key, JSON.stringify(data))
  } catch {
    /* Session-only when storage is unavailable. */
  }
}
const code = (e: unknown) => (e instanceof Error ? (e.name === 'Error' ? e.message : e.name) : 'UnknownError')

export function createProtocolRun(flex: Flex, catalog: ProtocolSource, host: Host = {}) {
  const defaults = defaultValues(catalog)
  const key = 'flex.protocol.v2.' + catalog.id
  const engine = flex.engine
  const refresh = () => host.refresh?.()
  const strategy = () => host.strategy?.() ?? 'simulate'
  const text = (zh: string, en: string) => (host.zh?.() ? zh : en)
  const cached = load(key, host.storage)
  let pinned = cached?.pinned === true
  let history: readonly ProtocolRecord[] = Object.freeze(
    Array.isArray(cached?.history) ? cached.history.filter((r: ProtocolRecord) => validRecord(r, catalog.title)).slice(0, 10).map(Object.freeze) : [],
  )
  const persist = () => save(key, host.storage, { pinned, history })
  // Only this tab may mark its own unfinished preview as interrupted on reload.
  const interrupted = load(key, host.tab)
  if (
    validRecord(interrupted, catalog.title) &&
    interrupted.result === 'stopped' &&
    !history.some((r) => r.runId === interrupted.runId)
  ) {
    history = Object.freeze([Object.freeze(interrupted), ...history].slice(0, 10))
    persist()
  }
  save(key, host.tab, null)
  let values: Values = defaults
  let analysis: ProtocolAnalysis | undefined
  let phase: ProtocolView['phase'] = 'idle',
    busy = false,
    message = '',
    index = 0,
    elapsedMs = 0,
    startedAt = 0,
    startedMs = 0,
    runId = ''
  let session: RunSession | undefined
  let preview = flex.assembly
  let stopWatching: (() => void) | undefined
  let labels: ProtocolView['steps'] = []
  let serial = 0
  const held = () =>
    ['left', 'right'].some((mount) => {
      const tool = engine.devices.at(mount)
      return tool && engine.devices.spatial.heldTips(tool).length > 0
    })
  const leftovers = () => engine.hasMissingTips || held()
  function invalidate() {
    labels = []
    message = ''
    analysis = undefined
  }
  function notice() {
    if (message === 'InvalidParameters') return text('参数无效，请检查输入。', 'Check the parameter values.')
    if (message === 'StaleLayout')
      return text('装配已变化，请重新检查。', 'Configuration changed. Check again.')
    if (message === 'LayoutNotApplied')
      return text('装配加载失败，请重试。', 'Could not load this layout. Try again.')
    if (message === 'DeviceBusy') return text('设备正在执行其他动作。', 'The device is busy.')
    if (message) return message
    if (phase === 'waiting') return session?.prompt || text('请确认后继续。', 'Tap Resume to continue.')
    if (phase === 'setup') {
      if (leftovers()) return text('重新运行前请重置吸头。', 'Reset tips before starting another run.')
      if ((session && !session.ready) || preview !== flex.assembly)
        return text('装配已变化，请重新检查。', 'Configuration changed. Check again.')
      if (!session)
        return strategy() === 'verify'
          ? text(
              '当前配置与协议不符。请先调整配置。',
              'The configuration does not match. Adjust the layout first.',
            )
          : text('请核对并应用本次协议配置。', 'Review and apply the protocol layout.')
    }
    return ''
  }
  function read(): ProtocolView {
    const zh = !!host.zh?.()
    const hasTips = leftovers()
    const ready =
      phase === 'setup' &&
      !!session?.ready &&
      session === flex.runSession &&
      !busy &&
      !hasTips &&
      !engine.blocked
    return {
      id: catalog.id,
      title: catalog.title,
      author: catalog.author,
      api: catalog.api,
      pinned,
      description: catalog.description,
      params: catalog.parameters.map((p) => ({ ...p, value: values[p.key] })),
      rows: analysis ? compareSetup(analysis.layout, flex.assembly, zh) : [],
      liquids: [],
      strategy: strategy(),
      supported: message !== 'InvalidParameters',
      ready,
      busy,
      doorOpen: engine.motion.door > 0,
      canUndo: !!host.canUndo?.(),
      message: notice(),
      phase,
      runId,
      steps: labels,
      index,
      elapsedMs,
      history,
      hasTips,
    }
  }
  function unbind() {
    stopWatching?.()
    stopWatching = undefined
    if (session?.ready) session.invalidate()
    session = undefined
  }
  async function check() {
    unbind()
    preview = flex.assembly
    if (analysis) analysis=projectedLayout(analysis,preview,!!flex.frameCapture)
    if (!analysis || leftovers() || !compareSetup(analysis.layout, preview, false).every((r) => r.match))
      return
    const result = await flex.prepareRun(hardwareRequirements(preview), 'verify', preview)
    if (result.ready) session = result.session
  }
  function progress() {
    if (!session) return
    elapsedMs = Math.max(0, engine.now - startedMs)
  }
  function record(result: RunOutcome, error?: string): ProtocolRecord {
    return Object.freeze({
      runId,
      title: catalog.title,
      startedAt,
      endedAt: Date.now(),
      elapsedMs,
      result,
      completed: session?.history.filter((r) => r.status === 'succeeded').length ?? 0,
      total: analysis!.steps.length,
      analysisId: analysis!.analysisId,
      parameters: values,
      ...(error ? { error } : {}),
    })
  }
  function tick() {
    if (phase !== 'running') return
    const second = Math.floor(elapsedMs / 1000)
    progress()
    if (second !== Math.floor(elapsedMs / 1000)) refresh()
  }
  async function finish(owner: RunSession, error?: string) {
    if (owner !== session || history.some((r) => r.runId === runId)) return
    stopWatching?.()
    stopWatching = undefined
    progress()
    const result: RunOutcome =
      owner.status === 'completed' ? 'completed' : owner.status === 'stopped' ? 'stopped' : 'failed'
    message = result === 'failed' ? (error ?? 'RunFailed') : ''
    const entry = record(result, message || undefined)
    history = Object.freeze([entry, ...history].slice(0, 10))
    persist()
    save(key, host.tab, null)
    phase = result
    refresh()
  }
  function play() {
    const owner = session,
      plan = analysis
    if (!owner || !plan || !read().ready || engine.motion.door > 0) return
    startedAt = Date.now()
    startedMs = engine.now
    phase = 'running'
    index = elapsedMs = 0
    save(key, host.tab, record('stopped', 'Interrupted'))
    stopWatching = owner.subscribe(() => {
      const status = owner.status
      if (status === 'waiting' || status === 'paused' || status === 'running' || status === 'stopping') {
        progress()
        if (phase !== status) {
          phase = status
          refresh()
        }
      }
    })
    const work = runSequence(owner,plan.steps,(i)=>{
      index = i
      progress()
      if (host.tab && i > 0) save(key, host.tab, record('stopped', 'Interrupted'))
      refresh()
    })
    refresh()
    void work.then(
      () => finish(owner),
      (e) => finish(owner, code(e)),
    )
  }

  async function act(action: ProtocolAction) {
    if (busy) return
    const { type } = action
    if (type === 'pin' && phase === 'idle') {
      pinned = !pinned
      persist()
      refresh()
      return
    }
    if (type === 'pause') {
      if (phase === 'running') session?.pause()
      return
    }
    if (type === 'resume') {
      if (phase === 'paused' || phase === 'waiting') session?.resume()
      return
    }
    if (type === 'stop') {
      if (session?.active && ['running', 'paused', 'waiting'].includes(phase)) {
        session.pause()
        engine.settleHandling()
        session.stop()
      }
      return
    }
    if (phase === 'setup' && type === 'play') {
      play()
      return
    }
    if (phase === 'idle' && (type === 'set' || type === 'reset')) {
      if (type === 'set' && !validValue(catalog.parameters.find((p) => p.key === action.key), action.value)) {
        analysis = undefined
        labels = []
        message = 'InvalidParameters'
        refresh()
        return
      }
      values = type === 'set' ? Object.freeze({ ...values, [action.key]: action.value }) : defaults
      invalidate()
      refresh()
      return
    }
    const done = outcomes.includes(phase)
    if (
      (type === 'exitSetup' && phase === 'setup') ||
      (done && (type === 'again' || type === 'dashboard') && !leftovers())
    ) {
      unbind()
      if (type !== 'again') values = defaults
      invalidate()
      index = elapsedMs = 0
      runId = ''
      phase = 'idle'
      refresh()
      return
    }
    if (type === 'analyze') {
      if (phase !== 'idle' || message === 'InvalidParameters') return
      phase = 'analyzing'
      runId = Date.now().toString(36) + '-' + ++serial + '-' + Math.random().toString(36).slice(2, 10)
    } else if (type === 'clearTips') {
      if ((!done && phase !== 'setup') || !leftovers()) return
    } else if (phase !== 'setup' || !analysis || !['check', 'apply', 'undo'].includes(type)) return
    message = ''
    busy = true
    refresh()
    try {
      if (type === 'analyze') {
        await host.frame?.()
        analysis = checkedAnalysis(catalog.analyze(values))
        labels = Object.freeze(analysis.steps.map(({ request, label }, i) =>
          Object.freeze({ key: request.key ?? String(i), label }),
        ))
        phase = 'setup'
      }
      if (type === 'apply') {
        if (strategy() !== 'simulate' || leftovers() || session?.ready) return
        if (preview !== flex.assembly) throw new Error('StaleLayout')
        const layout = analysis!.layout
        if (!compareSetup(layout, preview, false).every((r) => r.match))
          await flex.applyProtocolLayout(preview,analysis!.origin
            ? previewAnalysis(preview,analysis!.origin,!!flex.frameCapture).next
            : stageLayout(layout,preview))
      }
      if (type === 'undo' && host.canUndo?.()) {
        unbind()
        if (!(await host.undo?.())) throw new Error('LayoutNotApplied')
      }
      if (type === 'clearTips') {
        if (held()) {
          if (!host.clearAttachedTips) throw new Error('TipsStillAttached')
          await host.clearAttachedTips()
        }
        engine.resetTipRacks()
        host.refreshModels?.()
      }
      if (phase === 'setup') await check()
    } catch (e) {
      if (phase === 'analyzing') {
        phase = 'idle'
        runId = ''
        invalidate()
      }
      message = code(e)
    } finally {
      busy = false
      refresh()
    }
  }
  return {
    act,
    read,
    tick,
    get waitingKey() {
      return phase === 'waiting' ? runId + '/' + index : undefined
    },
  }
}
