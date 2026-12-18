import { HeaterShakerContext, InstrumentContext, type Flex } from '../api/flex.ts'
import type { RunSession } from './runSession.ts'
import { hardwareRequirements } from '../runtime/runSetup.ts'
import {
  analyzeDemo,
  catalog,
  compareSetup,
  defaults,
  parameters,
  stageLayout,
  validValue,
  type Values,
  type DemoAnalysis,
} from '../runtime/protocolCatalog.ts'
import type { ProtocolAction, ProtocolRecord, ProtocolView, RunOutcome } from '../runtime/protocolView.ts'

type Store = Pick<Storage, 'getItem' | 'setItem'>
type Host = {
  zh?: () => boolean
  strategy?: () => ProtocolView['strategy']
  refresh?: () => void
  refreshModels?: () => void
  canUndo?: () => boolean
  undo?: () => Promise<boolean>
  storage?: Store
  tab?: Store
  frame?: () => Promise<void>
}
const key = 'flex.on-device.' + catalog.id + '.v1'
const outcomes = ['completed', 'failed', 'stopped']
const validRecord = (r: ProtocolRecord) =>
  r &&
  typeof r.runId === 'string' &&
  r.title === catalog.title &&
  outcomes.includes(r.result) &&
  [r.startedAt, r.endedAt, r.elapsedMs, r.completed, r.total].every((n) => Number.isFinite(n) && n >= 0) &&
  r.completed <= r.total &&
  (r.error === undefined || typeof r.error === 'string')
function load(store?: Store) {
  try {
    return JSON.parse(store?.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
function save(store: Store | undefined, data: unknown) {
  try {
    store?.setItem(key, JSON.stringify(data))
  } catch {
    /* Session-only when storage is unavailable. */
  }
}
const code = (e: unknown) => (e instanceof Error ? (e.name === 'Error' ? e.message : e.name) : 'UnknownError')

export function createProtocolRun(flex: Flex, host: Host = {}) {
  const engine = flex.engine
  const refresh = () => host.refresh?.()
  const strategy = () => host.strategy?.() ?? 'simulate'
  const text = (zh: string, en: string) => (host.zh?.() ? zh : en)
  const cached = load(host.storage)
  let pinned = cached?.pinned === true
  let history: readonly ProtocolRecord[] = Object.freeze(
    Array.isArray(cached?.history) ? cached.history.filter(validRecord).slice(0, 10).map(Object.freeze) : [],
  )
  const persist = () => save(host.storage, { pinned, history })
  // Only this tab may mark its own unfinished preview as interrupted on reload.
  const interrupted = load(host.tab)
  if (
    validRecord(interrupted) &&
    interrupted.result === 'stopped' &&
    !history.some((r) => r.runId === interrupted.runId)
  ) {
    history = Object.freeze([Object.freeze(interrupted), ...history].slice(0, 10))
    persist()
  }
  save(host.tab, null)
  let values: Values = defaults
  let analysis: DemoAnalysis | undefined = analyzeDemo(values)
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
  let labels: ProtocolView['steps'] = [],
    labelLanguage: boolean | undefined
  let serial = 0
  const held = () =>
    [flex.pipettes.left, flex.pipettes.right].find(
      (tool): tool is InstrumentContext => tool instanceof InstrumentContext && tool.has_tip,
    )
  const leftovers = () => engine.hasMissingTips || !!held()
  function reanalyze() {
    labels = []
    message = ''
    try {
      analysis = analyzeDemo(values)
    } catch (e) {
      analysis = undefined
      message = code(e)
    }
  }
  function notice() {
    if (message.startsWith('UnsupportedParameter:')) {
      const p = parameters(values, !!host.zh?.()).find((p) => p.key === message.split(':')[1])
      return (
        (p?.name ?? '') +
        ' · ' +
        text(
          '此演示仅支持该项的默认值。可修改循环次数或读板仪。',
          'Use the default here. Cycles and the plate reader can be changed.',
        )
      )
    }
    if (message === 'InvalidParameters') return text('参数无效，请检查输入。', 'Check the parameter values.')
    if (message === 'StaleLayout')
      return text('装配已变化，请重新检查。', 'Configuration changed. Check again.')
    if (message === 'LayoutNotApplied')
      return text('装配加载失败，请重试。', 'Could not load this layout. Try again.')
    if (message === 'DeviceBusy') return text('设备正在执行其他动作。', 'The device is busy.')
    if (message) return message
    if (phase === 'waiting')
      return text(
        '读板演示结束，无测量数据。点击继续。',
        'Reader preview finished. No measurements. Tap Resume.',
      )
    if (phase === 'setup') {
      if (leftovers()) return text('重新运行前请重置吸头。', 'Reset tips before starting another run.')
      if ((session && !session.ready) || preview !== flex.assembly)
        return text('装配已变化，请重新检查。', 'Configuration changed. Check again.')
      if (!session)
        return strategy() === 'verify'
          ? text(
              '当前配置与演示不符。请先调整配置。',
              'The configuration does not match. Adjust the layout first.',
            )
          : text('请核对并应用本次演示配置。', 'Review and apply the demo layout.')
    }
    return ''
  }
  function read(): ProtocolView {
    const zh = !!host.zh?.()
    if (analysis && (!labels.length || labelLanguage !== zh)) {
      labels = Object.freeze(
        analysis.steps.map((b) => Object.freeze({ key: b.key, label: zh ? b.zh : b.en })),
      )
      labelLanguage = zh
    }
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
      api: catalog.source.api,
      pinned,
      description:
        catalog.displayName +
        ' · ' +
        text(
          '离线机械演示，不执行实验或生成测量结果。',
          'Offline motion preview. No experiment or measurement results.',
        ),
      params: parameters(values, zh),
      rows: analysis ? compareSetup(analysis.layout, flex.assembly, zh) : [],
      liquids: [],
      strategy: strategy(),
      supported: !!analysis,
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
      parameters: analysis!.params,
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
    let result: RunOutcome =
      owner.status === 'completed' ? 'completed' : owner.status === 'stopped' ? 'stopped' : 'failed'
    const shaker = engine.devices.at('C1')
    if (shaker instanceof HeaterShakerContext && shaker.current_speed) {
      phase = 'stopping'
      refresh()
      try {
        await shaker.deactivate_shaker()
      } catch (e) {
        result = 'failed'
        error = code(e)
      }
    }
    message = result === 'failed' ? (error ?? 'RunFailed') : ''
    const entry = record(result, message || undefined)
    history = Object.freeze([entry, ...history].slice(0, 10))
    persist()
    save(host.tab, null)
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
    save(host.tab, record('stopped', 'Interrupted'))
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
    const work = owner.run(async () => {
      for (const slot of Object.keys(plan.layout)) {
        const item = engine.devices.at(slot)
        if (!item || item.part !== plan.layout[slot]) throw new Error('StaleLayout')
        owner.bind(item, slot)
      }
      for (const [i, b] of plan.steps.entries()) {
        if (!owner.active) throw new Error('RunClosed')
        const item = b.subject ? engine.devices.at(b.subject) : undefined
        if (b.subject && !item) throw new Error('MissingSubject')
        index = i
        progress()
        const command = item ? { ...b.command, id: item.id } : b.command
        // Persist only the last completed boundary, never a speculative endpoint.
        if (host.tab && i > 0) save(host.tab, record('stopped', 'Interrupted'))
        const pending = owner.execute(command)
        refresh()
        await pending
      }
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
      if (type === 'set' && !validValue(action.key, action.value)) {
        analysis = undefined
        labels = []
        message = 'InvalidParameters'
        refresh()
        return
      }
      values = type === 'set' ? Object.freeze({ ...values, [action.key]: action.value }) : defaults
      reanalyze()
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
      reanalyze()
      index = elapsedMs = 0
      runId = ''
      phase = 'idle'
      refresh()
      return
    }
    if (type === 'analyze') {
      if (phase !== 'idle' || !analysis) return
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
        phase = 'setup'
      }
      if (type === 'apply') {
        if (strategy() !== 'simulate' || leftovers() || session?.ready) return
        if (preview !== flex.assembly) throw new Error('StaleLayout')
        const layout = analysis!.layout
        if (!compareSetup(layout, preview, false).every((r) => r.match))
          await flex.applyProtocolLayout(preview, stageLayout(layout, preview))
      }
      if (type === 'undo' && host.canUndo?.()) {
        unbind()
        if (!(await host.undo?.())) throw new Error('LayoutNotApplied')
      }
      if (type === 'clearTips') {
        const tool = held()
        if (tool) {
          const location = await flex.createProtocolContext().load_waste_chute()
          await tool.drop_tip({ location })
        }
        engine.resetTipRacks()
        host.refreshModels?.()
      }
      if (phase === 'setup') await check()
    } catch (e) {
      if (phase === 'analyzing') phase = 'idle'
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
