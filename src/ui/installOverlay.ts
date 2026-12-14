import { t } from '../i18n'
import { partName } from './sceneText'
import type { InstallAction, InstallPart, InstallStep } from '../flex/runtime/install'

export type InstallOverlay = {
  part: InstallPart
  slot: string
  action: InstallAction
  stage: InstallStep | 'loading'
  accessoryOnly?: boolean
  lidMoving?: boolean
  plate?: string
  motionPart?: InstallPart
  ports: number[]
  paused: boolean
  bank: number
  port?: number
  choose: (port: number) => void
  focus: (side: number) => void
  pause: () => void
  cancel: () => void
  skip: () => void
  pick: (x: number, y: number) => number | undefined
}
type Paint = {
  box: (x: number, y: number, w: number, h: number, r: number, color: string, stroke?: string) => void
  surfaceBox: (x: number, y: number, w: number, h: number, r: number, dark: boolean) => void
  text: (
    s: string,
    x: number,
    y: number,
    size: number,
    color: string,
    weight: number,
    align: CanvasTextAlign,
    w: number,
  ) => void
  add: (name: string, x: number, y: number, w: number, h: number, action: () => void) => boolean
}

export function installName(part: InstallPart) {
  switch (part) {
    case 'cycler':
      return t('热循环模块', 'Thermocycler')
    case 'magnetic':
      return t('磁力块', 'Magnetic Block')
    case 'shaker':
      return t('加热振荡模块', 'Heater-Shaker')
    case 'temperature':
      return t('温控模块', 'Temperature')
    default:
      return partName(part)
  }
}

function label({ stage, action, part: selected, motionPart, lidMoving, accessoryOnly }: InstallOverlay) {
  const part = motionPart ?? selected
  const remove = action === 'remove'
  if (accessoryOnly && (stage === 'align' || stage === 'seat')) {
    if (part.endsWith('Magnetic'))
      return remove ? t('移出磁力块', 'Removing block') : t('放置磁力块', 'Seating block')
    if (part.endsWith('Covered'))
      return remove ? t('移除槽盖', 'Removing cover') : t('放置槽盖', 'Fitting cover')
    return remove ? t('移出附件', 'Removing insert') : t('放置附件', 'Fitting insert')
  }
  switch (stage) {
    case 'loading':
      return t('准备部件', 'Preparing parts')
    case 'loosen':
      return remove ? t('固定甲板', 'Securing slot') : t('松开甲板螺钉', 'Releasing screws')
    case 'lift':
      return remove ? t('放回甲板', 'Returning plate') : t('移出甲板', 'Lifting plate')
    case 'align':
      return remove ? t('移出模块', 'Removing module') : t('对准模块', 'Aligning module')
    case 'connect':
      if (part === 'reader')
        return remove ? t('移出读板盖', 'Removing lid') : t('对准读板盖', 'Aligning lid')
      if (part.startsWith('stacker'))
        return remove ? t('退出侧窗', 'Clearing window') : t('对准堆栈导轨', 'Aligning track')
      return remove ? t('断开模块接头', 'Disconnecting') : t('连接模块接头', 'Connecting cables')
    case 'seat':
      return remove ? t('抬起模块', 'Lifting module') : t('模块落座', 'Seating module')
    case 'tighten':
      if (lidMoving) return remove ? t('合上模块盖', 'Closing lid') : t('打开模块盖', 'Opening lid')
      return remove ? t('松开模块螺钉', 'Releasing screws') : t('固定模块', 'Securing module')
    case 'choose':
      return t('等待 USB 连接', 'Awaiting USB')
    case 'plug':
      return remove ? t('拔出接头', 'Unplugging') : t('插入接头', 'Connecting')
    case 'done':
      return t('保存甲板配置', 'Updating deck')
  }
}

// The overlay replaces the orbit toolbar only for the duration of a task.
// Port buttons are an accessible alternative to picking the physical sockets.
export function drawInstallOverlay(
  s: InstallOverlay,
  width: number,
  height: number,
  { box, surfaceBox, text, add }: Paint,
) {
  const w = 362,
    x = Math.round((width - w) / 2)
  const choosing = s.stage === 'choose'
  const active = s.stage !== 'loading' && s.stage !== 'done'
  const mint = '#9ef2dc'
  function action(
    title: string,
    caption: string,
    left: number,
    top: number,
    size: number,
    click: () => void,
    on = false,
    enabled = true,
  ) {
    const hot = enabled && add(title, left, top, size, 36, click)
    box(left, top, size, 36, 10, on ? '#205b56' : hot ? '#365166' : '#ffffff0c')
    text(
      caption,
      left + size / 2,
      top + 18,
      12.5,
      !enabled ? '#8996a2' : on ? mint : '#f2f7fc',
      600,
      'center',
      size - 7,
    )
  }
  const y = height - 67
  surfaceBox(x, 14, w, 46, 15, true)
  const pair = s.part === 'cycler' || s.part.startsWith('vacuum')
  const badgeWidth = pair ? 68 : 44
  box(x + 7, 21, badgeWidth, 32, 10, '#224e53')
  text(
    pair ? (s.part === 'cycler' ? 'A1 + B1' : 'A3 + A4') : s.slot,
    x + 7 + badgeWidth / 2,
    37,
    14,
    mint,
    700,
    'center',
    badgeWidth - 4,
  )
  text(installName(s.part), x + badgeWidth + 18, 37, 14, '#fff', 600, 'left', 110)
  if (s.plate) {
    surfaceBox(x + 36, 64, w - 72, 31, 10, true)
    text(s.plate, x + w / 2, 80, 12.5, '#d4e8ea', 550, 'center', w - 88)
  }
  const title = s.paused ? t('已暂停', 'Paused') : label(s)
  text(
    title + (s.stage === 'plug' ? ' · USB-' + s.port : ''),
    x + w - 15,
    37,
    13,
    mint,
    600,
    'right',
    pair ? 144 : 163,
  )
  if (choosing) {
    surfaceBox(x, y - 55, w, 48, 14, true)
    for (let id = 1; id <= 8; id++) {
      const free = s.ports.includes(id)
      const start = x + 6 + (id - 1) * 43 + (id > 4 ? 8 : 0)
      action(
        'USB-' + id,
        String(id),
        start,
        y - 49,
        41,
        () => s.choose(id),
        free && (id <= 4 ? -1 : 1) === s.bank,
        free,
      )
      if (!free) box(start + 10, y - 32, 21, 1.5, 1, '#b2bac3')
    }
  }
  surfaceBox(x, y, w, 48, 15, true)
  if (choosing) {
    action(
      t('查看左侧接口', 'View left ports'),
      t('左侧', 'Left'),
      x + 6,
      y + 6,
      114,
      () => s.focus(-1),
      s.bank < 0,
    )
    action(
      t('查看右侧接口', 'View right ports'),
      t('右侧', 'Right'),
      x + 124,
      y + 6,
      114,
      () => s.focus(1),
      s.bank > 0,
    )
  } else {
    const pause = s.paused ? t('继续', 'Resume') : t('暂停', 'Pause')
    action(pause, pause, x + 6, y + 6, 114, s.pause, s.paused, active)
    action(t('跳过动画', 'Skip animation'), t('跳过', 'Skip'), x + 124, y + 6, 114, s.skip, false, active)
  }
  action(
    t('取消安装流程', 'Cancel session'),
    t('取消', 'Cancel'),
    x + 242,
    y + 6,
    114,
    s.cancel,
    false,
    s.stage !== 'done',
  )
}
