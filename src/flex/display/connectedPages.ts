import { rows, usbPort, type Assembly } from '../runtime/assembly.ts'
import type { ProtocolRecord } from '../runtime/protocolView.ts'
import { BLUE, INK, LIGHT_RED, MUTED, PALE, PANEL, RED, WHITE, type Painter } from './protocolPaint.ts'
import { createPanelKeyboard } from './connectedKeyboard.ts'
import { createFileManager } from './connectedFiles.ts'
import { radio } from './settingComponents.ts'

export type ConnectedRoot = 'NetworkSettings' | 'RobotName' | 'Devices' | 'FileManager'
type ConnectedPage = ConnectedRoot | 'EthernetConnectionDetails' | 'RobotSettingsWifi'
  | 'RobotSettingsJoinOtherNetwork' | 'RobotSettingsSelectAuthenticationType'
  | 'RobotSettingsSetWifiCred' | 'RobotSettingsWifiConnect' | 'AlternativeSecurityTypeModal' | 'ConnectViaUSB'
type ConnectedData = {
  assembly: () => Assembly | undefined
  history: () => readonly ProtocolRecord[]
}

// Only project virtual ports. Stored USB numbers are the printed host labels,
// not the reversed indices used by the cable meshes. Stacker S ports are per row.
function deviceList(p: Painter, state: Assembly, back: () => void) {
  const { t, label, box } = p
  const names: Record<string, string> = {
    cycler: 'Opentrons Thermocycler Module GEN2',
    reader: 'Opentrons Absorbance Plate Reader',
    temperature: 'Opentrons Temperature Module GEN2',
    shaker: 'Opentrons Heater-Shaker Module',
  }
  const devices: { name: string; port: number; branch: number }[] = []
  for (const [slot, item] of Object.entries(state)) {
    if (!item) continue
    const port = usbPort(state, slot)
    if (port === undefined) continue
    if (item.part.startsWith('stacker')) {
      devices.push({ name: 'Opentrons Flex Stacker', port, branch: rows.indexOf(slot[0]) + 1 })
    } else if (names[item.part]) devices.push({ name: names[item.part], port, branch: 0 })
  }
  p.back(t('Devices', '设备'), back)
  if (!devices.length) {
    neutral(p, t('No devices connected', '未连接任何设备'), 124, 436)
    return
  }
  devices.sort((a, b) => a.port - b.port || a.branch - b.branch)
  label(t('Device', '设备'), 64, 142, 22)
  label(t('Location', '位置'), 740, 142, 22)
  p.list(166, 434, devices.length * 80 + 32, start => {
    devices.forEach(({ name, port, branch }, i) => {
      const y = start + i * 80
      box(40, y, 944, 72, PANEL, 12)
      label(name, 64, y + 36, 22, INK, 400, 644)
      const tag = 'USB-' + port + (branch ? ' / S-' + branch : '')
      const width = p.width(tag, 22, 600) + 32
      box(740, y + 14, width, 44, WHITE, 8)
      label(tag, 756, y + 36, 22)
    })
  })
}

function neutral(p: Painter, text: string, y: number, h: number) {
  p.box(40, y, 944, h, PANEL, 12)
  p.label(text, 512, y + h / 2, 32, INK, 600, 864, 'center')
}

export function createConnectedPages(data?: ConnectedData) {
  let page: ConnectedPage = 'NetworkSettings'
  const keyboard = createPanelKeyboard()
  const files = createFileManager()
  let secured = true
  let ssid = ''
  function open(key: ConnectedRoot) {
    keyboard.reset()
    files.reset()
    ssid = ''
    secured = true
    page = key
  }
  function openSetupNetwork(type: 'wifi' | 'usb') {
    open('NetworkSettings')
    page = type === 'usb' ? 'ConnectViaUSB' : 'RobotSettingsWifi'
  }
  function paint(p: Painter, back: () => void, _name: string, rename: (value: string) => void, setup = false) {
    const { t, box, button, label, glyph, add, multi } = p
    box(0, 0, 1024, 600, WHITE, 0)
    const network = setup ? back : () => open('NetworkSettings')
    function header(title: string, goBack: () => void) {
      if (setup) {
        glyph('back', 64, 62, 48)
        add(0, 10, 116, 100, goBack)
        label(title, 512, 62, 40, INK, 700, 562, 'center')
      } else p.back(title, goBack)
    }
    const wifi = () => {
      keyboard.reset()
      ssid = ''
      page = 'RobotSettingsWifi'
    }
    const security = () => { page = 'RobotSettingsSelectAuthenticationType' }
    const failed = () => { page = 'RobotSettingsWifiConnect' }
    const proceed = () => {
      if (secured) {
        keyboard.reset()
        page = 'RobotSettingsSetWifiCred'
      } else failed()
    }
    switch (page) {
      case 'Devices':
        deviceList(p, data?.assembly() ?? {}, back)
        return
      case 'FileManager':
        files.paint(p, back, data?.history() ?? [])
        return
      case 'RobotName':
        // In normal use the official editor starts empty and goes straight
        // back to the list. The confirmation screen belongs to unboxing.
        keyboard.paint(p, 'name', back, value => {
          rename(value)
          back()
        })
        return
      case 'NetworkSettings':
        p.back(t('Network settings', '网络设置'), back)
        for (const ethernet of [false, true]) {
          const y = ethernet ? 220 : 124
          box(40, y, 944, 88, PANEL, 12)
          if (ethernet) {
            box(69, y + 27, 38, 34, INK, 4)
            box(73, y + 32, 30, 19, PANEL, 1)
            box(80, y + 50, 16, 6, PANEL, 0)
            for (let j = 0; j < 6; j++) box(77 + j * 4, y + 32, 2, 6, INK, 0)
          } else glyph('network', 88, y + 44, 44)
          label(ethernet ? t('Ethernet', '以太网') : 'Wi-Fi', 136, y + 44)
          box(652, y + 37, 14, 14, MUTED, 7)
          label(t('Not connected', '未连接'), 678, y + 44, 22, MUTED)
          glyph('next', 936, y + 44, 44)
          add(40, y, 944, 88, ethernet ? () => { page = 'EthernetConnectionDetails' } : wifi)
        }
        return
      case 'EthernetConnectionDetails': {
        p.back(t('Ethernet', '以太网'), network)
        const fields = [t('IP Address', 'IP 地址'), t('Subnet Mask', '子网掩码'), t('MAC Address', 'MAC 地址')]
        fields.forEach((field, i) => {
          const y = 124 + i * 68
          box(40, y, 944, 60, PANEL, 8)
          label(field, 56, y + 30, 22)
          label(t('No data', '无数据'), 968, y + 30, 22, MUTED, 400, 500, 'right')
        })
        multi(t('Connect an Ethernet cable to the back of the robot and a network switch or hub.',
          '将以太网线从工作站背面接口连接到网络交换机或集线器。'), 512, 499, 920, 28, MUTED, 400, 2, 'center')
        return
      }
      case 'RobotSettingsWifi':
        header(setup ? t('Select a network', '选择一个网络') : 'Wi-Fi', network)
        box(40, 124, 944, 80, PANEL)
        glyph('plus', 92, 164, 40)
        label(t('Join other network', '加入其他网络'), 128, 164)
        add(40, 124, 944, 80, () => { page = 'RobotSettingsJoinOtherNetwork' })
        label(t('Searching for networks…', '正在搜索网络…'), 512, 348, 32, MUTED, 600, 944, 'center')
        label(t('Offline preview · Network scanning is off', '离线预览 · 不会扫描网络'), 512, 395, 22, MUTED, 400, 944, 'center')
        return
      case 'RobotSettingsJoinOtherNetwork':
        keyboard.paint(p, 'network', wifi, value => {
          ssid = value
          keyboard.reset()
          security()
        }, setup)
        return
      case 'RobotSettingsSelectAuthenticationType':
      case 'AlternativeSecurityTypeModal':
        header(t('Select a security type', '选择一个安全类型'), wifi)
        button(t('Continue', '继续'), 800, 32, 184, 60, proceed)
        radio(p, 156, t('WPA2 Personal', 'WPA2 个人'), secured, () => { secured = true },
          t('Most labs use this method', '大多数实验室都使用此方法'), 114)
        radio(p, 278, t('None', '无'), !secured, () => { secured = false },
          t('Not recommended', '不推荐'), 114)
        label(t('Your MAC address is unavailable', '无法获取 MAC 地址'), 512, 439, 28, MUTED, 400, 944, 'center')
        label(t('Need another security type?', '需要另一种安全类型吗？'), 512, 516, 22, MUTED, 600, 944, 'center')
        add(40, 483, 944, 66, () => { page = 'AlternativeSecurityTypeModal' })
        if (page === 'AlternativeSecurityTypeModal') {
          p.dim(security, 212, 119, 600, 362)
          label(t('Alternative security types', '可选的安全类型'), 244, 167, 28, INK, 700, 470)
          label('×', 768, 167, 36, INK, 400, 56, 'center')
          add(726, 119, 86, 96, security)
          box(212, 211, 600, 1, PANEL, 0)
          multi(t('The Opentrons App supports connecting Flex to various enterprise access points. Connect via USB and finish setup in the app.',
            'Opentrons 应用程序支持将 Flex 连接到各种企业接入点。通过 USB 连接并在应用程序中完成设置。'),
            244, 300, 536, 22, MUTED, 400, 5)
          button(t('Connect via USB', '通过 USB 连接'), 244, 389, 536, 60, () => { page = 'ConnectViaUSB' })
        }
        return
      case 'RobotSettingsSetWifiCred':
        // Read-only preview. No key values from this page are ever collected.
        keyboard.paint(p, 'preview', setup ? security : wifi, failed, setup)
        return
      case 'RobotSettingsWifiConnect':
        p.back('Wi-Fi', wifi)
        box(40, 156, 944, 296, LIGHT_RED, 12)
        p.mark(512, 230, false, 48, RED)
        multi(t('Failed to connect to ', '无法连接到 ') + ssid, 512, 308, 864, 32, INK, 600, 2, 'center')
        label(t('Network connections are unavailable in this simulator.', '模拟器不建立网络连接。'), 512, 386, 22, MUTED, 400, 904, 'center')
        button(t('Change network', '更改网络'), 40, 484, 468, 76, wifi, PALE, INK, 28, 38)
        button(t('Try again', '重试'), 516, 484, 468, 76, secured ? proceed : security, BLUE, WHITE, 28, 38)
        return
      case 'ConnectViaUSB':
        for (let i = 0; i < 6; i++) box(i * 172, 0, 166, 6, i < 2 ? BLUE : PANEL, 0)
        glyph('back', 64, 56, 48)
        add(0, 8, 112, 98, network)
        label('USB', 512, 56, 40, INK, 700, 944, 'center')
        box(40, 156, 944, 404, PANEL, 12)
        p.mark(512, 219, false, 48, INK)
        label(t('No connection found', '未找到连接'), 512, 290, 32, INK, 600, 820, 'center')
        const steps = [
          t('1. Connect the USB A-to-B cable to the robot’s USB-B port.', '1. 将 USB A 转 B 线连接到工作站的 USB-B 接口。'),
          t('2. Connect the cable to an open USB port on your computer.', '2. 将另一端连接到计算机上的空闲 USB 接口。'),
          t('3. Launch the Opentrons App on the computer to continue.', '3. 在计算机上启动 Opentrons 应用程序以继续。'),
        ]
        steps.forEach((line, i) => label(line, 512, 351 + 42 * i, 25, MUTED, 400, 882, 'center'))
        label(t('Offline preview', '离线预览'), 512, 508, 22, MUTED, 400, 882, 'center')
        return
    }
  }
  return {
    open, openSetupNetwork, paint,
    get page(): string { return page === 'FileManager' ? files.page : page },
  }
}
