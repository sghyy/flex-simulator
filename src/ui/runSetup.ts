import type { Flex } from '../flex/api/flex'
import type { RunSetupControls, RunSetupView } from '../flex/display/runSetupPage'
import type { Locale } from '../i18n'
import { restoreSnapshot } from '../bench/stock'
import { change, usbPort, type Assembly } from '../flex/runtime/assembly'
import {
  hardwareRequirements,
  planHardware,
  SetupAnalysisError,
  type HardwarePlan,
  type RunRequirements,
  type RunStrategy,
} from '../flex/runtime/runSetup'
import { partName } from './sceneText'

type Profile = { id: string; zh: string; en: string; target: RunRequirements }
type Feedback = 'verify' | 'applied' | 'undone' | 'failed'
type Host = {
  language(): Locale
  refresh(): void
  saved(): string | null
  canUndo(): boolean
  undo(): Promise<boolean>
}

function examples(): Profile[] {
  const preset = (name: 'full' | 'optics' | 'vacuum') =>
    hardwareRequirements(change({}, { kind: 'preset', name }))
  return [
    {
      id: 'temperature',
      zh: '双移液器与温控模块',
      en: 'Two pipettes + temperature module',
      target: {
        scope: 'dependencies',
        positions: { left: 'single1000', right: 'eight50', extension: 'grip', C1: 'temperature' },
      },
    },
    { id: 'full', zh: '满配硬件', en: 'Full hardware setup', target: preset('full') },
    { id: 'optics', zh: '读板与堆栈', en: 'Plate reader + stacker', target: preset('optics') },
    { id: 'vacuum', zh: '真空与扩展', en: 'Vacuum + staging', target: preset('vacuum') },
  ]
}

function rows(
  plan: HardwarePlan,
  language: Locale,
  target: RunRequirements,
  strategy: RunStrategy,
): RunSetupView['rows'] {
  const zh = language === 'zh-CN'
  const names: Record<string, string> = zh
    ? { left: '左挂载位', right: '右挂载位', extension: '扩展挂载位', roof: '顶部' }
    : { left: 'Left mount', right: 'Right mount', extension: 'Extension', roof: 'Top' }
  const changes = new Set(plan.changes.map((d) => d.slot))
  const position = (slot: string) => {
    const part = plan.next[slot]?.part ?? plan.initial[slot]?.part
    if (slot === 'left' && part?.startsWith('head')) return zh ? '左右安装位' : 'Both mounts'
    if (part === 'cycler') return 'A1 + B1'
    if (part?.startsWith('vacuum')) return 'A3 + A4'
    if (part && /stacker|staging/i.test(part)) return slot + ' + ' + slot[0] + '4'
    return (
      names[slot] ??
      slot.replace(/\++$/, (marks) => (zh ? ' 第' + marks.length + '层' : ' level ' + marks.length))
    )
  }
  // A single slot with a displaced rack and a missing module needs one visible row.
  const keys = new Set([...changes, ...Object.keys(target.positions)])
  const value = (state: Assembly, slot: string, required = false) => {
    const part =
      required && strategy === 'verify' ? (target.positions[slot] ?? state[slot]?.part) : state[slot]?.part
    if (!part) return '—'
    const port = required && strategy === 'verify' ? target.usbPorts?.[slot] : usbPort(state, slot)
    return partName(part, language) + (port ? ' · USB ' + port : '')
  }
  return [...keys].map((slot) => {
    const displaced = plan.changes.some((d) => d.slot === slot && d.kind === 'blocked')
    let required = value(plan.next, slot, true)
    if (!plan.next[slot]) {
      required = displaced ? (zh ? '移除占位耗材' : 'Remove labware') : zh ? '移除硬件' : 'Remove hardware'
    } else if (
      strategy === 'verify' &&
      !target.usbPorts?.[slot] &&
      plan.changes.some((d) => d.slot === slot && d.kind === 'usb')
    ) {
      required += zh ? ' · 改接空闲 USB' : ' · Free up port'
    }
    return {
      slot: position(slot),
      actual: value(plan.initial, slot),
      required,
      match: !changes.has(slot),
    }
  })
}

export function runSetupControls(flex: Flex, host: Host) {
  const defaults = examples()
  let custom: Profile | undefined
  let saved: Profile | undefined
  let savedJson: string | null = null
  let selected = defaults[0].id
  let strategy: RunStrategy = 'verify'
  let pending = false
  let revision = 0
  let prepared: { target: RunRequirements; sessionId: string } | undefined
  let feedback: Feedback | undefined
  let cache: { target: RunRequirements; state: Assembly; plan?: HardwarePlan } | undefined

  function clearPreparation() {
    // Settings owns only its own comparison session. Never invalidate an on-device preparation.
    if (flex.runSession?.ready && flex.runSession.id === prepared?.sessionId) flex.invalidatePreparation()
    prepared = undefined
    feedback = undefined
    revision++
  }

  function sessionReady(target?: RunRequirements) {
    const session = flex.runSession
    return (
      !!session &&
      !!prepared &&
      prepared.target === target &&
      prepared.sessionId === session.id &&
      session.ready
    )
  }

  function profiles() {
    let raw: string | null = null
    try {
      raw = host.saved()
    } catch {
      /* Storage can be disabled in a local file. */
    }
    if (raw !== savedJson) {
      if (saved?.id === selected) clearPreparation()
      savedJson = raw
      saved = undefined
      if (raw) {
        try {
          const target = hardwareRequirements(restoreSnapshot(raw).state, true)
          saved = { id: 'saved', zh: '已保存的硬件与 USB', en: 'Saved hardware + USB', target }
        } catch {
          /* Do not replace an unreadable saved layout with a preset. */
        }
      }
    }
    return [...(custom ? [custom] : []), ...defaults, ...(saved ? [saved] : [])]
  }

  function inspect(list: Profile[]) {
    const target = list.find((p) => p.id === selected)?.target
    if (!target) return
    if (cache?.state !== flex.assembly || cache.target !== target) {
      revision++
      feedback = undefined
      cache = { target, state: flex.assembly }
      try {
        cache.plan = planHardware(flex.assembly, target)
      } catch {
        /* The selected layout may require a hub port unavailable on this machine. */
      }
    }
    return cache
  }

  function busy() {
    return pending || flex.engine.blocked
  }

  async function submit(action: RunStrategy | 'undo') {
    if (busy() || (action !== 'undo' && action !== strategy)) return
    const preview = inspect(profiles())
    if (action === 'undo' ? !host.canUndo() : !preview?.plan || sessionReady(preview.target)) return
    pending = true
    feedback = undefined
    host.refresh()
    let result: Feedback | undefined
    try {
      if (action === 'undo') {
        result = (await host.undo()) ? 'undone' : 'failed'
        if (result === 'undone') clearPreparation()
      } else {
        const outcome = await flex.prepareRun(preview!.target, action, preview!.state)
        if (outcome.ready) {
          prepared = { target: preview!.target, sessionId: outcome.session.id }
          if (outcome.changed) result = 'applied'
        } else result = 'verify'
      }
    } catch {
      result = 'failed'
    }
    pending = false
    inspect(profiles())
    feedback = result
    host.refresh()
  }

  const controls: RunSetupControls = {
    read() {
      const language = host.language()
      const zh = language === 'zh-CN'
      const list = profiles()
      const preview = inspect(list)
      const plan = preview?.plan
      const ready = !!plan?.ready && sessionReady(preview?.target)
      const analysis = preview?.target.analysis
      const confirmRemoval = plan?.changes.some((d) => d.kind === 'blocked')
      const notices = {
        verify: zh
          ? '校验未通过。请按标记的差异调整装配，再返回此页。'
          : 'Check failed. Correct the highlighted positions and return here.',
        applied: zh
          ? '硬件已替换，工作台库存保持不变。'
          : 'Hardware replaced. Workbench inventory is unchanged.',
        undone: zh ? '已恢复替换前的配置。' : 'Previous layout restored.',
        failed: zh
          ? '未完成操作，请检查当前装配后重试。'
          : 'Setup failed. Check the installed hardware and try again.',
      }
      let message = ''
      if (analysis === 'pending') {
        message = zh ? '正在等待分析完成，当前装配保持不变。' : 'Waiting for analysis. Hardware is unchanged.'
      } else if (analysis === 'failed') {
        message = zh ? '分析失败，请重新分析后再准备。' : 'Analysis failed. Retry analysis before setup.'
      } else if (!plan) {
        message = zh
          ? '此配置不可用，请检查已保存的布局或选择其他配置。'
          : 'Setup unavailable. Check the saved layout or choose another.'
      } else if (feedback && (feedback !== 'applied' || ready)) {
        message = notices[feedback]
      } else if (confirmRemoval && strategy === 'verify') {
        message = zh
          ? '请先在展厅移除占位耗材，再按表中要求调整硬件。'
          : 'Remove obstructing labware in the showroom before adjusting hardware.'
      } else if (confirmRemoval) {
        message = zh
          ? '替换时需移除占位耗材，确认后可撤销。'
          : 'Replacement will remove obstructing labware. You can undo this change.'
      } else if (ready) {
        message = zh
          ? '硬件已核对，会话已准备，尚未启动。'
          : 'Hardware checked. Session prepared, not started.'
      } else if (plan.ready) {
        message = zh
          ? '硬件匹配。确认后创建运行会话，不会自动启动。'
          : 'Hardware matches. Confirm to prepare a session without starting it.'
      }
      return {
        profiles: list.map(({ id, zh: caption, en }) => ({ id, title: zh ? caption : en })),
        selected,
        strategy,
        ready,
        matched: !!plan?.ready,
        scope: preview?.target.scope ?? 'exact',
        analysis,
        revision,
        busy: busy(),
        canUndo: host.canUndo(),
        rows: plan ? rows(plan, language, preview.target, strategy) : [],
        confirmRemoval,
        message: busy() ? '' : message,
      }
    },
    select(id) {
      if (busy() || id === selected || !profiles().some((p) => p.id === id)) return
      clearPreparation()
      selected = id
    },
    choose(next) {
      if (busy() || strategy === next) return
      clearPreparation()
      strategy = next
    },
    verify: () => void submit('verify'),
    apply: () => void submit('simulate'),
    undo: () => void submit('undo'),
  }
  // Publishing a requirement never changes the machine or authorizes a replacement.
  function setRunTarget(target: RunRequirements) {
    if (busy()) throw new Error('DeviceBusy')
    try {
      planHardware(flex.assembly, target)
    } catch (e) {
      if (!(e instanceof SetupAnalysisError)) throw e
    }
    const copy = structuredClone(target)
    clearPreparation()
    custom = { id: 'run', zh: '当前运行的硬件要求', en: 'Current run requirements', target: copy }
    selected = custom.id
    strategy = 'verify'
    host.refresh()
  }
  return { controls, setRunTarget }
}
