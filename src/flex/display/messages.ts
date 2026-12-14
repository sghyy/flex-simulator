// The touchscreen has its own vocabulary and selected language. Names in the
// language picker stay in their native script, so it can be used in either locale.
export const languages = [
  { id: 'en-US', name: 'English (US)' },
  { id: 'zh-CN', name: '中文' },
] as const
export type DisplayLanguage = (typeof languages)[number]['id']

const en = {
  Protocols: 'Protocols',
  Instruments: 'Instruments',
  Settings: 'Settings',
  recent: 'No recent runs',
  recentHint: 'After you run some protocols, they will appear here.',
  emptyProtocols: 'No protocols to show!',
  protocolsHint: 'Send a protocol from the Opentrons App to get started.',
  quickTransfer: 'Quick transfer',
  Left: 'Left Mount',
  Right: 'Right Mount',
  Extension: 'Extension Mount',
  both: 'Left + Right Mounts',
  empty: 'Empty',
  instrument: 'Instrument',
  network: 'Network settings',
  disconnected: 'Not connected',
  robot: 'Robot name',
  version: 'Robot system version',
  currentVersion: 'Current Version',
  releaseNotes: 'View latest release notes at',
  language: 'Language',
  files: 'File manager',
  filesHint: 'Download and delete robot files.',
  lights: 'Status LEDs',
  updates: 'Automatically download updates',
  sleep: 'Touchscreen sleep',
  brightness: 'Touchscreen brightness',
  camera: 'Camera preferences',
  devices: 'Devices',
  privacy: 'Privacy',
  home: 'Home gantry',
  restart: 'Restart robot',
  shutdown: 'Turn off robot',
  deck: 'Deck configuration',
  noPort: 'No free USB ports',
  unavailable: 'Unavailable',
  lightsOff: 'Lights off',
  confirmRestart: 'Restart robot?',
  confirmShutdown: 'Turn off robot?',
  cancel: 'Cancel',
}

export type Message = keyof typeof en
const zh: Record<Message, string> = {
  Protocols: '协议',
  Instruments: '硬件',
  Settings: '设置',
  recent: '无最近运行记录',
  recentHint: '运行协议后，记录将显示在这里。',
  emptyProtocols: '没有可显示的协议！',
  protocolsHint: '从 Opentrons App 发送协议即可开始。',
  quickTransfer: '快速移液',
  Left: '左侧安装座',
  Right: '右侧安装座',
  Extension: '扩展安装座',
  both: '左侧+右侧移液器安装位',
  empty: '空',
  instrument: '硬件',
  network: '网络设置',
  disconnected: '未连接',
  robot: '机器人名称',
  version: '机器人系统版本',
  currentVersion: '当前版本',
  releaseNotes: '查看最新发行说明',
  language: '语言 (Language)',
  files: '文件管理器',
  filesHint: '下载和删除机器人上的文件。',
  lights: '状态LED灯',
  updates: '自动下载更新',
  sleep: '触控屏休眠',
  brightness: '触控屏亮度',
  camera: '摄像头偏好设置',
  devices: '设备',
  privacy: '隐私',
  home: '龙门架归位',
  restart: '重新启动工作站',
  shutdown: '关闭机器人',
  deck: '甲板配置',
  noPort: '没有空闲的 USB 接口',
  unavailable: '不可用',
  lightsOff: '关闭灯光',
  confirmRestart: '要重新启动工作站吗？',
  confirmShutdown: '要关闭机器人吗？',
  cancel: '取消',
}

export const messages = { 'en-US': en, 'zh-CN': zh }

// Compact captions on the device are independent of the simulator locale.
const deckNames: Record<string, [string, string, string?, string?]> = {
  temperature: ['Temperature Module', '温控模块', 'Temp'],
  shaker: ['Heater-Shaker', '加热振荡模块', 'Shaker', '加热振荡'],
  cycler: ['Thermocycler', '热循环模块', 'Cycler'],
  reader: ['Absorbance Reader', '吸光度读板仪', 'Reader', '读板仪'],
  vacuum: ['Vacuum Module', '真空模块', 'Vacuum'],
  vacuumShort: ['Vacuum · Short collar', '真空模块 · 短围框'],
  vacuumTall: ['Vacuum · Tall collar', '真空模块 · 高围框'],
  vacuumSpacerShort: ['Vacuum · Short spacer (legacy)', '真空模块 · 旧版短垫块'],
  vacuumSpacerTall: ['Vacuum · Tall spacer (legacy)', '真空模块 · 旧版高垫块'],
  magnetic: ['Magnetic Block', '磁力块', 'Magnetic'],
  stacker: ['Flex Stacker', '堆栈模块', 'Stacker'],
  stackerChute: ['Stacker + waste chute', '堆栈与废料槽', 'Chute', '废料槽'],
  stackerChuteCovered: ['Stacker + covered waste chute', '堆栈与带盖废料槽'],
  stackerMagnetic: ['Stacker + magnetic block', '堆栈与磁力块', 'Magnetic', '磁力块'],
  staging: ['Staging area', '扩展板', 'Staging'],
  stagingMagnetic: ['Staging + magnetic block', '扩展板与磁力块', 'Magnetic', '磁力块'],
  trash: ['Trash bin', '废料桶'],
  chute: ['Waste chute', '废料槽', 'Chute'],
  chuteCovered: ['Covered waste chute', '带盖废料槽'],
  chuteStaging: ['Staging + waste chute', '扩展板与废料槽', 'Chute', '废料槽'],
  chuteStagingCovered: ['Staging + covered waste chute', '扩展板与带盖废料槽'],
}
export function fixtureLabel(part: string, language: DisplayLanguage, compact = false) {
  const index = language === 'zh-CN' ? 1 : 0
  const names = deckNames[part]
  return (compact && names?.[index + 2]) || names?.[index] || part
}

export function instrumentLabel(name: string | null, language: DisplayLanguage) {
  if (!name) return messages[language].empty
  if (language === 'en-US') return name
  if (name === 'Flex Gripper') return 'Flex 转板抓手'
  return name
    .replace('1-Channel ', '单通道 ')
    .replace('8-Channel ', '八通道 ')
    .replace('96-Channel ', '96 通道 ')
}
