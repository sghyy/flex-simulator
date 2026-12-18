import { createConnectedPages } from './connectedPages.ts'
import { createPanelKeyboard } from './connectedKeyboard.ts'
import { languages } from './messages.ts'
import { BLUE, INK, LIGHT_RED, MUTED, PALE, PANEL, RED, WHITE, painter, type Painter } from './protocolPaint.ts'
import { radio } from './settingComponents.ts'

type SetupPage = 'ChooseLanguage' | 'Welcome' | 'NetworkSetupMenu' | 'ConnectViaEthernet'
  | 'NetworkDetailsModal' | 'ConnectViaWifi' | 'ConnectViaUSB' | 'CheckUpdates' | 'ErrorUpdateSoftware'
  | 'EmergencyStop' | 'RobotNameEditor' | 'ConfirmRobotName' | 'WelcomeModal'

// Local vector artwork sized to the three ODD illustration slots. These shapes
// never depend on the 3D scene, the installed payload or remote assets.
function artwork(p: Painter, x: number, y: number, w: number, h: number, finish = false) {
  const { ctx, box } = p
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(w / 904, h / 189)
  box(0, 0, 904, 189, '#ecf3ff', 24)
  ctx.clip()
  const path = (d: string, color: string) => {
    ctx.fillStyle = color
    ctx.fill(new Path2D(d))
  }
  path('M0 107 Q78 176 157 104 T345 111 L418 189 H0Z', '#c5dbff')
  path('M0 33 Q49 52 62 100 T162 189 H0Z', '#ffa66e')
  path('M107 -10 Q233 86 334 -5Z', '#dfb0ed')
  path('M619 190 Q677 19 787 70 T944 34 L904 189Z', '#b4ebcf')
  path('M762 190 Q788 128 848 132 T918 63 V190Z', '#13835d')
  path('M902 -8 Q819 93 687 -5Z', '#94baff')
  const dots = [
    [175, 121, '#fbb728'], [231, 69, '#117658'], [280, 130, '#9054bf'], [581, 34, '#ff8955'],
    [661, 117, '#ffb229'], [711, 54, '#a03da7'], [794, 115, '#fff'], [548, 144, BLUE], [85, 42, BLUE],
  ] as const
  for (const [cx, cy, c] of dots) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(cx * .1)
    box(-9, -6, 24, 12, c, 6)
    ctx.restore()
  }
  if (finish) {
    path('M362 189 L337 107 L409 125 L464 82 L524 122 L593 104 L554 189Z', '#2966df')
    path('M391 106 Q350 -7 461 39 Q465 2 545 19 Q597 64 519 112 L449 151Z', '#ffd069')
    path('M452 8 L467 65 L522 44 L489 91 L535 121 L476 113 L452 165 L437 112 L376 134 L411 87 L373 54 L426 61Z', '#9354c4')
    box(421, 58, 62, 62, WHITE, 31)
    p.glyph('check', 452, 89, 38, '#0d865b')
  } else {
    box(325, 12, 250, 184, WHITE, 15)
    box(334, 28, 232, 166, INK, 10)
    box(342, 36, 216, 144, '#bfdcfd', 5)
    box(342, 36, 216, 36, '#b4c1d5', 4)
    box(350, 43, 200, 4, WHITE, 2)
    box(380, 61, 39, 62, INK, 6)
    box(389, 70, 21, 43, WHITE, 3)
    box(397, 121, 5, 20, INK, 1)
    box(342, 159, 216, 24, '#53627c', 0)
    box(367, 148, 90, 13, '#fdb533', 2)
    for (let j = 0; j < 8; j++)box(373 + j * 10, 151, 5, 7, '#cb7210', 1)
    box(494, 52, 116, 80, INK, 8)
    box(500, 58, 104, 68, WHITE, 4)
    box(507, 68, 64, 6, BLUE, 3)
    for (let j = 0; j < 3; j++)box(507, 80 + j * 13, 90, 9, j === 1 ? '#7de2ba' : '#dde4f2', 2)
    path('M223 189 L244 114 L294 114 L318 189Z', '#69afed')
    box(243, 107, 52, 12, '#3065b7', 4)
    box(624, 152, 89, 40, '#f8c753', 5)
    for (let i = 0; i < 4; i++) box(630 + i * 21, 123, 13, 40, '#ac70c2', 4)
  }
  ctx.restore()
}

function emergencyStop(p: Painter) {
  const { ctx, box } = p
  ctx.save()
  ctx.translate(512, 270)
  ctx.strokeStyle = INK
  ctx.lineWidth = 7
  ctx.stroke(new Path2D('M47 12 C70 7 80 46 108 28 S 124 -15 145 -15'))
  box(142, -24, 35, 18, INK, 4)
  box(176, -22, 14, 14, '#84909b', 1)
  box(-66, -23, 132, 78, INK, 15)
  box(-66, -36, 132, 75, '#f6c440', 15)
  for (const dx of [-52, 52]) for (const dy of [-22, 22]) box(dx - 3, dy - 3, 6, 6, MUTED, 3)
  for (const [y, r, c] of [[2, 41, INK], [-8, 32, '#9f1718'], [-26, 36, '#b02524'], [-35, 37, RED]] as const) {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.ellipse(0, y, r, r * .68, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  box(-19, -49, 31, 6, '#ff7070', 3)
  ctx.restore()
}

function transportIcon(p: Painter, i: number, x: number, y: number) {
  if (i === 0) { p.glyph('network', x, y, 60, BLUE); return }
  const { ctx } = p
  ctx.save()
  ctx.translate(x, y)
  ctx.lineWidth = 5
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.strokeStyle = BLUE
  if (i === 1) {
    ctx.stroke(new Path2D('M-23 -22H23V13H12V22H-12V13H-23Z M-12 -16V-5 M-4 -16V-5 M4 -16V-5 M12 -16V-5'))
  } else {
    ctx.stroke(new Path2D('M0 24V-23 M-6 -16L0 -25L6 -16 M0 9Q-17 4 -17 -5V-9 M0 2Q17 -3 17 -9V-15'))
    p.box(-6, 16, 12, 12, BLUE, 6)
    p.box(-22, -15, 10, 10, BLUE, 5)
    p.box(12, -20, 10, 10, BLUE, 0)
  }
  ctx.restore()
}

// Browse-only onboarding. Nothing here gets a device, preferences, session or
// backend reference. Closing or re-opening discards both name and locale edits.
export function createFirstSetup() {
  const network = createConnectedPages()
  const keyboard = createPanelKeyboard()
  let current: SetupPage = 'ChooseLanguage'
  let zh = false
  let name = ''
  function open(useChinese: boolean) {
    zh = useChinese
    name = ''
    current = 'ChooseLanguage'
    network.open('NetworkSettings')
    keyboard.reset()
  }
  function paint(host: Painter, exit: () => void) {
    // Share canvas and hit testing while keeping this preview's language local.
    const p = painter(host.ctx, zh, 0)
    const { t, box, label, glyph, add, multi, button } = p
    const preview = t('Preview next page', '预览下一页')
    const close = () => { open(false); exit() }
    const menu = () => { current = 'NetworkSetupMenu' }
    const check = () => { current = 'CheckUpdates' }
    const stop = () => { current = 'EmergencyStop' }
    const previous = (go: () => void) => {
      glyph('back', 62, 62, 48)
      add(0, 12, 116, 100, go)
    }
    const heading = (s: string) =>
      label(s, 512, 62, 40 * Math.min(1, 800 / p.width(s, 40, 700)), INK, 700, 806, 'center')
    const bottom = (text: string, go: () => void) => button(text, 40, 484, 944, 76, go, BLUE, WHITE, 28, 38)
    const meter = (step: number) => {
      for (let i = 0; i < 6; i++)box(171 * i, 0, 169, 10, i < step ? BLUE : PANEL, 0)
    }
    box(0, 0, 1024, 600, WHITE, 0)
    switch (current) {
      case 'ChooseLanguage':
        previous(close)
        heading(t('Choose your language', '选择语言'))
        label(t('Select a language to personalize your experience.', '请选择使用语言。'), 512, 143, 28, INK, 400, 944, 'center')
        languages.forEach((l, i) => radio(p, 188 + i * 88, l.name, zh === (l.id === 'zh-CN'), () => { zh = l.id === 'zh-CN' }))
        label(t('Preview only. Your settings won’t change.', '仅供预览，当前设置不会改变。'), 512, 422, 22, MUTED, 400, 944, 'center')
        bottom(t('Continue', '继续'), () => { current = 'Welcome' })
        break
      case 'Welcome':
        artwork(p, 60, 76, 904, 189)
        glyph('back', 62, 42, 44)
        add(0, 0, 116, 76, () => { current = 'ChooseLanguage' })
        label(t('Welcome to your Opentrons Flex!', '欢迎使用您的 Opentrons Flex！'), 512, 305, 40, INK, 700, 904, 'center')
        multi(t("Quickly run protocols and check on your robot's status right on your lab bench.",
          '在实验室台面上快速运行协议并检查工作站状态。'), 512, 379, 638, 28, MUTED, 400, 3, 'center')
        button(t('Get started', '开始'), 372, 454, 280, 76, menu, BLUE, WHITE, 28, 38)
        break
      case 'NetworkSetupMenu': {
        meter(1)
        previous(() => { current = 'Welcome' })
        heading(t('Choose network type', '选择网络类型'))
        multi(t('You’ll use this connection to run software updates and load protocols onto your Opentrons Flex.',
          '您将使用此连接来运行软件更新，并将协议加载到您的 Opentrons Flex 上。'),
          512, 155, 828, 28, MUTED, 400, 3, 'center')
        const cards = [
          ['Wi-Fi', t('Find a network in your lab or enter your own.', '在您的实验室中找到一个网络，或者输入您自己的网络。')],
          [t('Ethernet', '以太网'), t('Connect to your lab’s wired network.', '连接到您实验室的有线网络。')],
          ['USB', t('Connect directly to a computer (running the Opentrons App).', '直接连接到计算机（运行 Opentrons 应用程序）。')],
        ]
        cards.forEach(([title, hint], i) => {
          const x = 40 + i * 320
          box(x, 242, 304, 310, PALE, 40)
          transportIcon(p, i, x + 152, 310)
          label(title, x + 152, 378, 28, INK, 700, 272, 'center')
          multi(hint, x + 152, 455, 259, 22, INK, 400, 4, 'center')
          add(x, 242, 304, 310, () => {
            if (i === 1) current = 'ConnectViaEthernet'
            else {
              current = i === 0 ? 'ConnectViaWifi' : 'ConnectViaUSB'
              network.openSetupNetwork(i === 0 ? 'wifi' : 'usb')
            }
          })
        })
        break
      }
      case 'ConnectViaUSB':
      case 'ConnectViaWifi':
        network.paint(p, menu, '', () => { }, true)
        if (network.page === 'RobotSettingsWifi') bottom(preview, check)
        // USB goes straight to the E-stop. Wi-Fi and Ethernet visit updates.
        if (network.page === 'ConnectViaUSB') button(preview, 724, 32, 260, 60, stop)
        if (network.page === 'RobotSettingsWifiConnect') button(preview, 724, 32, 260, 60, check)
        meter(2)
        break
      case 'ConnectViaEthernet':
      case 'NetworkDetailsModal':
        meter(2)
        previous(menu)
        heading(t('Ethernet', '以太网'))
        box(40, 140, 944, 312, PANEL, 12)
        p.mark(512, 210, false, 48, MUTED)
        label(t('No network found', '未找到网络'), 512, 287, 32, INK, 600, 880, 'center')
        multi(t('Connect an Ethernet cable to the back of the robot and a network switch or hub.',
          '将以太网线从工作站背面接口连接到网络交换机或集线器。'), 512, 355, 756, 28, MUTED, 400, 3, 'center')
        button(t('View network details', '查看网络详细信息'), 40, 484, 468, 76, () => { current = 'NetworkDetailsModal' }, PALE, INK, 28, 38)
        button(preview, 516, 484, 468, 76, check, BLUE, WHITE, 28, 38)
        if (current === 'NetworkDetailsModal') {
          const dismiss = () => { current = 'ConnectViaEthernet' }
          p.dim(dismiss, 147, 115, 730, 370)
          transportIcon(p, 1, 202, 168)
          label(t('Ethernet', '以太网'), 252, 168, 28, INK, 700)
          label('×', 826, 168, 40, INK, 400, 48, 'center')
          add(780, 115, 97, 100, dismiss)
          const fields = [t('IP Address', 'IP 地址'), t('Subnet Mask', '子网掩码'), t('MAC Address', 'MAC 地址')]
          fields.forEach((field, i) => {
            box(179, 228 + i * 70, 666, 62, PANEL, 8)
            label(field, 195, 259 + i * 70, 22)
            label(t('No data', '无数据'), 829, 259 + i * 70, 22, MUTED, 400, 320, 'right')
          })
        }
        break
      case 'CheckUpdates':
        meter(3)
        box(40, 40, 944, 520, PANEL, 12)
        previous(menu)
        glyph('version', 512, 178, 80, MUTED)
        label(t('Checking for updates', '正在检查更新'), 512, 284, 40, INK, 700, 880, 'center')
        label(t('Offline preview · No update check will run', '离线预览 · 不会检查或下载更新'), 512, 352, 22, MUTED, 400, 880, 'center')
        button(preview, 332, 442, 360, 76, () => { current = 'ErrorUpdateSoftware' }, BLUE, WHITE, 28, 38)
        break
      case 'ErrorUpdateSoftware':
        meter(3)
        box(40, 40, 944, 412, LIGHT_RED, 12)
        previous(menu)
        p.mark(512, 157, false, 60, RED)
        label(t('Software update error', '软件更新错误'), 512, 260, 40, INK, 700, 880, 'center')
        label(t('Update service unavailable in offline preview.', '离线预览不提供更新服务。'), 512, 315, 28, MUTED, 400, 880, 'center')
        button(t('Proceed without update', '跳过更新以继续'), 40, 484, 468, 76, stop, PALE, INK, 28, 38)
        button(t('Try again', '重试'), 516, 484, 468, 76, check, BLUE, WHITE, 28, 38)
        break
      case 'EmergencyStop':
        meter(4)
        previous(menu)
        heading(t('Install the E-stop', '安装紧急停止按钮'))
        box(40, 156, 944, 296, PANEL, 12)
        emergencyStop(p)
        multi(t('Connect the E-stop to an auxiliary port on the back of the robot.',
          '将紧急停止按钮连接到工作站背面的端口。'), 512, 382, 824, 31, MUTED, 600, 2, 'center')
        bottom(preview, () => { keyboard.reset(); current = 'RobotNameEditor' })
        break
      case 'RobotNameEditor':
        meter(5)
        keyboard.paint(p, 'name', stop, value => { name = value; current = 'ConfirmRobotName' }, true)
        break
      case 'ConfirmRobotName':
        meter(6)
        previous(() => { current = 'RobotNameEditor' })
        heading(zh ? name + '，喜欢它！' : name + ', love it!')
        artwork(p, 40, 136, 944, 236, true)
        label(t('Preview only · Your robot name has not changed.', '仅供预览 · 未更改工作站名称。'), 512, 419, 27, MUTED, 400, 944, 'center')
        button(t('Finish setup', '完成设置'), 366, 484, 292, 76, () => { current = 'WelcomeModal' }, BLUE, WHITE, 28, 38)
        break
      case 'WelcomeModal':
        // Static preview of the dashboard underneath. This modal does not
        // acknowledge any onboarding route or trigger the real status lights.
        label(name, 40, 56, 32 * Math.min(1, 209 / p.width(name, 32, 600)), INK, 600, 213)
        label(t('Protocols', '协议'), 280, 56, 32, MUTED, 600, 180)
        label(t('Instruments', '仪器'), 470, 56, 32, MUTED, 600, 203)
        label(t('Settings', '设置'), 700, 56, 32, MUTED, 600, 180)
        for (const y of [44, 62, 80]) box(950, y - 5, 10, 10, MUTED, 5)
        box(40, 124, 944, 436, PANEL, 12)
        p.dim(close, 245, 78, 534, 444)
        artwork(p, 285, 118, 454, 128)
        label(t('Welcome to your dashboard!', '欢迎来到您的控制面板！'), 512, 282, 28, INK, 700, 470, 'center')
        multi(t('A place to run protocols, manage your instruments, and view robot status.',
          '运行协议、管理设备及查看工作站状态的地方。'), 512, 353, 454, 22, MUTED, 400, 3, 'center')
        button(t('Next', '下一步'), 285, 422, 454, 60, close)
        break
    }
    host.hits.push(...p.hits)
  }
  return {
    open, paint,
    get page(): string {
      return current === 'ConnectViaWifi' && network.page !== 'RobotSettingsWifi' ? network.page : current
    },
  }
}
