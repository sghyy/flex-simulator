import { t } from '../i18n.ts'
import type { Menu } from './hudTypes.ts'
import type { Page } from '../flex/display/instrumentFlow.ts'
import type { Vector3 } from 'three'

export type InteractionPrompt = {
  key: string
  title: string
  detail: string
  point?: Vector3
  blocked?: boolean
  quiet?: boolean
}

export type ScreenNotice = 'far' | 'blocked' | 'adjust' | 'ready'
export type InteractionCue = {
  key: string
  kind: 'action' | 'blocked' | 'feedback'
  title: string
  detail: string
  target?: 'screen' | number
  point?: Vector3
  control?: 'tap' | 'walk' | 'choose' | 'mouse'
}

export function actionCue(prompt: InteractionPrompt): InteractionCue {
  return {
    key: prompt.key,
    kind: prompt.blocked ? 'blocked' : 'action',
    title: prompt.title,
    detail: prompt.detail,
    point: prompt.point,
    control: prompt.blocked ? undefined : 'tap',
  }
}
type CueContext = {
  installation: Menu['installation']
  step: string | null
  notice?: ScreenNotice
  moving: boolean
  readable: boolean
  captured: boolean
  mobile: boolean
}

// Only describe actions the operator can perform now. The existing wizard
// decides which steps are active and drives all automatic mechanical motion.
const steps: Record<Exclude<Page, 'firmware'> | 'error' | 'exit', [string, string]> = {
  choose: ['选择移液器类型', 'Choose a pipette type'],
  before: ['确认准备工作', 'Check the setup'],
  carriage: ['解锁滑架', 'Unlock the carriage'],
  plate: ['安装固定板', 'Fit the mounting plate'],
  takePlate: ['取下固定板', 'Remove the mounting plate'],
  lock: ['固定滑架', 'Secure the carriage'],
  mount: ['安装仪器', 'Attach the instrument'],
  detach: ['卸载仪器', 'Detach the instrument'],
  detached: ['完成卸载', 'Finish removal'],
  cleared: ['准备安装移液器', 'Prepare to attach the pipette'],
  attached: ['准备校准', 'Prepare for calibration'],
  probe: ['安装校准探针', 'Attach the probe'],
  removeProbe: ['收回探针', 'Return the probe'],
  removeChute: ['暂时移开废料槽', 'Lift the waste chute'],
  returnChute: ['放回废料槽', 'Return the waste chute'],
  frontPin: ['校准前爪', 'Calibrate the front jaw'],
  rearPin: ['校准后爪', 'Calibrate the rear jaw'],
  storePin: ['收回校准销', 'Store the pin'],
  calibrated: ['完成校准', 'Finish calibration'],
  exit: ['确认退出', 'Confirm exit'],
  error: ['暂时无法继续', 'Unable to continue'],
}

export function resolveCue({
  installation: job,
  step,
  notice,
  moving,
  readable,
  captured,
  mobile,
}: CueContext): InteractionCue | undefined {
  if (job && !('instrument' in job)) {
    if (job.stage !== 'choose') return
    const socket = job.ports.find((p) => (p <= 4 ? -1 : 1) === job.bank)
    return {
      key: 'usb:' + job.slot,
      kind: job.ports.length ? 'action' : 'blocked',
      control: 'choose',
      target: socket,
      title: job.ports.length ? t('选择数据接口', 'Choose a USB port') : t('没有空闲接口', 'No free ports'),
      detail: socket
        ? t('点选亮起的接口，或选择下方编号。', 'Tap a highlighted port or its number below.')
        : job.ports.length
          ? t('这侧没有空闲接口，请切换到另一侧。', 'No free ports here. Switch to the other side.')
          : t('请取消安装，腾出接口后再试。', 'Cancel setup and free a port to continue.'),
    }
  }
  if (job?.phase === 'select')
    return {
      key: 'part:' + job.mount,
      kind: 'action',
      control: 'tap',
      title: t('选择移液器规格', 'Choose a pipette size'),
      detail: t('在下方选择要安装的量程。', 'Select a volume in the tray below.'),
    }
  if (job && job.phase !== 'waiting') return
  if (step && !Object.hasOwn(steps, step)) return
  // An approach request outlives its short announcement. Its identity
  // remains stable while walking, arriving and selecting a screen button.
  if (notice && step !== 'exit' && step !== 'error') {
    const key = step ? 'wizard:' + step : 'reach'
    if (moving)
      return {
        key,
        kind: 'action',
        target: 'screen',
        title: notice === 'adjust' ? t('调整站位', 'Adjusting position') : t('靠近触摸屏', 'Moving closer'),
        detail: t('停稳后，请再次点按屏幕。', 'Tap the display again when you stop.'),
      }
    if ((notice === 'blocked' || notice === 'far') && job?.phase === 'waiting' && !readable) {
      return {
        key,
        kind: 'blocked',
        target: 'screen',
        control: 'tap',
        title: t('回到触摸屏', 'Return to the display'),
        detail: t('点下方按钮，回到机载屏继续。', 'Use the button below to return to the display.'),
      }
    }
    if (notice === 'blocked' || (notice === 'far' && !readable)) {
      const blocked = notice === 'blocked'
      return {
        key,
        kind: 'blocked',
        target: 'screen',
        control: 'walk',
        title: blocked ? t('触摸屏被遮挡', 'Display obstructed') : t('距离太远', 'Too far away'),
        detail: blocked
          ? t('请移到机身正面，再点按屏幕。', 'Move to the front and tap the display.')
          : t('请走近设备右侧的触摸屏。', 'Walk closer to the display on the right.'),
      }
    }
    return {
      key,
      kind: 'action',
      control: captured ? 'mouse' : 'tap',
      target: 'screen',
      title: t('再次点按', 'Tap again'),
      detail: captured
        ? t('将白点移到屏幕按钮上，单击左键。', 'Move the dot over a button and click.')
        : mobile
          ? t('轻点机载屏上的按钮。', 'Tap a button on the display.')
          : t('点击机载屏上的按钮。', 'Click a button on the display.'),
    }
  }
  if (!step) return
  if (moving && job?.phase === 'waiting') return
  const key = 'wizard:' + step
  const title = t(...steps[step as keyof typeof steps])
  if (!readable && job?.phase === 'waiting')
    return {
      key,
      kind: step === 'error' ? 'blocked' : 'action',
      title,
      control: 'tap',
      target: 'screen',
      detail: t('点下方按钮，回到机载屏继续。', 'Use the button below to return to the display.'),
    }
  let detail = t('在机载屏上确认，继续下一步。', 'Confirm the next step on the display.')
  if (step === 'choose')
    detail = t('在机载屏上选择通道数并确认。', 'Select the channel count on the display.')
  if (step === 'exit') detail = t('在机载屏上选择退出或返回。', 'Choose Exit or Go back on the display.')
  if (step === 'error') detail = t('请检查屏幕提示，重试或退出。', 'Check the display, then retry or exit.')
  return {
    key,
    kind: step === 'error' ? 'blocked' : 'action',
    title,
    detail,
    control: 'tap',
    target: 'screen',
  }
}

export type EdgeArrow = { x: number; y: number; angle: number }

// An exit dialog, a return to an earlier step or a language change should
// not replay that step's chime. A new session can reuse the same keys.
export function cueHistory() {
  const played = new Set<string>()
  return {
    reset() {
      played.clear()
    },
    first(key: string) {
      if (played.has(key)) return false
      played.add(key)
      return true
    },
  }
}

// Clip a direction in camera space to a safe rectangle. Dividing a
// behind-camera point by negative W would send the viewer the wrong way.
export function edgeArrow(
  x: number,
  y: number,
  w: number,
  width: number,
  height: number,
  margin: { top: number; bottom: number; side: number },
): EdgeArrow | undefined {
  if (w > 0 && Math.abs(x) <= w && Math.abs(y) <= w) return
  const cx = width / 2,
    cy = height / 2
  let dx = x * cx,
    dy = -y * cy
  if (w <= 0) {
    // When looking almost directly away, turn horizontally first.
    if (Math.abs(dx) < 1e-5) dx = 1
    dy = Math.max(-0.5 * Math.abs(dx), Math.min(0.5 * Math.abs(dx), dy))
  }
  const len = Math.hypot(dx, dy)
  if (!(len > 0)) return
  const bound = dy < 0 ? margin.top : margin.bottom
  const safeX = Math.max(0, cx - margin.side),
    safeY = Math.max(1, cy - bound)
  const k = Math.min(dx ? safeX / Math.abs(dx) : Infinity, dy ? safeY / Math.abs(dy) : Infinity)
  return { x: Math.round(cx + dx * k), y: Math.round(cy + dy * k), angle: Math.atan2(dy, dx) }
}
