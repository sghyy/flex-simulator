import { t } from '../i18n'
import type { InstrumentPart, InstrumentAction, InstrumentMount } from '../flex/runtime/instruments'
import type { drawInstallOverlay, InstallOverlay } from './installOverlay'
type Paint = Parameters<typeof drawInstallOverlay>[3]

export type InstrumentOverlay = Pick<
  InstallOverlay,
  'pause' | 'skip' | 'cancel' | 'paused' | 'choose' | 'pick'
> & {
  instrument: InstrumentAction
  mount: InstrumentMount
  phase: 'waiting' | 'preparing' | 'select' | 'moving' | 'saving'
  choices: readonly InstrumentPart[]
  select: (part: InstrumentPart) => void
  display: () => void
  progress: number
  cleared: boolean
}

const captions: Record<InstrumentAction, [string, string]> = {
  front: ['移动至安装位', 'Moving to the front'],
  front96: ['依次放下左右滑架', 'Lowering both mounts'],
  lower96: ['移动至维护位', 'Positioning both mounts'],
  home: ['龙门架归位', 'Homing the gantry'],
  unlockCarriage: ['松开右侧滑架', 'Releasing right carriage'],
  lockCarriage: ['固定右侧滑架', 'Securing right carriage'],
  fitPlate: ['对齐并安装固定板', 'Fitting mounting plate'],
  removePlate: ['取下固定板', 'Removing mounting plate'],
  attach: ['对位与紧固', 'Aligning and fastening'],
  attach96: ['固定 96 通道移液器', 'Securing 96-channel pipette'],
  detach: ['松开并取下仪器', 'Releasing instrument'],
  check: ['识别仪器', 'Detecting instrument'],
  attachProbe: ['装上校准探针', 'Attaching probe'],
  removeProbe: ['收回校准探针', 'Returning probe'],
  removeChute: ['暂时取下废料槽', 'Lifting waste chute'],
  returnChute: ['放回废料槽', 'Returning waste chute'],
  calibrate: ['模拟校准移液器', 'Pipette calibration preview'],
  frontPin: ['安装前爪校准销', 'Attaching front pin'],
  rearPin: ['移至后爪', 'Transferring pin'],
  storePin: ['收回校准销', 'Storing calibration pin'],
  calibrateFront: ['模拟校准前爪', 'Front jaw calibration preview'],
  calibrateRear: ['模拟校准后爪', 'Rear jaw calibration preview'],
}

export function drawInstrumentOverlay(
  s: InstrumentOverlay,
  width: number,
  height: number,
  screen: boolean,
  { box, surfaceBox, text, add }: Paint,
) {
  const mint = '#9ef2dc',
    white = '#f4f7fc'
  function button(name: string, x: number, y: number, w: number, click: () => void, active = false) {
    const hot = add(name, x, y, w, 36, click)
    box(x, y, w, 36, 10, hot ? '#365166' : active ? '#205b56' : '#ffffff0c')
    text(name, x + w / 2, y + 18, 12.5, active ? mint : white, 600, 'center', w - 7)
  }
  if (s.phase === 'waiting') {
    if (!screen) {
      surfaceBox(width / 2 - 125, height - 66, 250, 50, 15, true)
      button(
        t('靠近触摸屏继续', 'Approach touchscreen'),
        width / 2 - 117,
        height - 59,
        234,
        s.display,
        true,
      )
    }
    return
  }
  if (s.instrument === 'check' && screen) return
  const place =
    s.mount === 'extension'
      ? t('夹爪', 'Gripper')
      : s.instrument === 'attach96' || s.instrument === 'front96' || s.instrument === 'lower96'
        ? t('双侧', 'Both')
        : s.mount === 'left'
          ? t('左侧', 'Left')
          : t('右侧', 'Right')
  const w = Math.min(width - 20, 480)
  const x = (width - w) / 2
  if (s.phase === 'select') {
    const cols = width < 520 ? 2 : s.choices.length
    const h = 64 + Math.ceil(s.choices.length / cols) * 83
    const y = height - h - 16
    surfaceBox(x, y, w, h, 17, true)
    text(
      place + '   /   ' + t('移液器', 'Pipettes'),
      x + 18,
      y + 27,
      16,
      white,
      600,
      'left',
      w - 110,
    )
    button(t('取消', 'Cancel'), x + w - 87, y + 9, 77, s.cancel)
    const bw = (w - 16) / cols
    s.choices.forEach((part, i) => {
      const n = part.startsWith('head') ? 96 : part.startsWith('eight') ? 8 : 1
      const label = n + t(' 通道', '-Channel'),
        volume = part.match(/\d+$/)![0] + ' µL'
      const dx = x + 12 + (i % cols) * bw,
        dy = y + 54 + Math.floor(i / cols) * 83
      const hot = add(label + ' ' + volume, dx, dy, bw - 8, 75, () => s.select(part))
      box(dx, dy, bw - 8, 75, 11, hot ? '#205b56' : '#ffffff0f', hot ? mint : '#ffffff20')
      text(label, dx + (bw - 8) / 2, dy + 21, 12, mint, 600, 'center', bw - 14)
      text(volume, dx + (bw - 8) / 2, dy + 48, 18, white, 600, 'center', bw - 14)
    })
    return
  }
  const title = s.phase === 'saving' ? t('更新仪器', 'Updating instrument') : t(...captions[s.instrument])
  const mx = width / 2
  const labelWidth = Math.min(w, 372)
  const cleared =
    s.cleared && (s.instrument === 'front' || s.instrument === 'lower96' || s.instrument === 'front96')
  surfaceBox(mx - labelWidth / 2, 14, labelWidth, cleared ? 69 : 46, 15, true)
  text(place + '   /   ' + title, mx, 36, 15, white, 600, 'center', labelWidth - 20)
  if (cleared)
    text(
      t('临时移开遮挡物，结束后放回', 'Obstacles set aside until the end'),
      mx,
      60,
      12,
      mint,
      500,
      'center',
      labelWidth - 20,
    )
  if (s.phase === 'saving') return
  const y = height - 69
  surfaceBox(x, y, w, 54, 16, true)
  if (s.phase === 'moving') {
    const size = (w - 20) / 3
    button(s.paused ? t('继续', 'Resume') : t('暂停', 'Pause'), x + 10, y + 10, size - 4, s.pause)
    button(t('跳过动作', 'Skip motion'), x + 10 + size, y + 10, size - 4, s.skip)
    box(x + 20, y + 3, Math.max(2, (w - 40) * s.progress), 2, 1, mint)
  }
  button(t('退出', 'Exit'), x + w - 10 - (w - 20) / 3, y + 10, (w - 20) / 3, s.cancel)
}
