import { locale, t, type Locale } from '../i18n'
import { category, labels, presets, tips, wares, type Preset } from '../flex/runtime/assembly'
import { slotName } from '../flex/visual/machine'

export const outOfReach = '距离太远，请走近触摸屏再操作'
export const screenBlocked = '触摸屏被遮挡，请移到设备正面'
export const screenAdjust = '正在调整站位，停稳后请再次点按'
export const screenReady = '靠近后，请再次点按触摸屏'
const slots: Record<string, string> = {
  left: 'Left mount',
  right: 'Right mount',
  extension: 'Gripper',
  roof: 'Top',
}
export const slotTitle = (slot: string) => t(slotName(slot), slots[slot] ?? slotName(slot))

// A layer number belongs to the product configuration, not the physical
// deck address used for camera framing or lab controls.
export function layerTitle(slot: string) {
  const level = slot.split('+').length
  return slotTitle(slot) + (level > 1 ? t(' · 第 ' + level + ' 层', ' · Layer ' + level) : '')
}

const groups: Record<string, string> = {
  工具: 'Tools',
  枪头盒: 'Tip racks',
  真空附件: 'Vacuum',
  模块: 'Modules',
  固定件: 'Fixtures',
  孔板: 'Plates',
  管架: 'Tubes',
  储液槽: 'Reservoirs',
  适配器: 'Adapters',
  铝块: 'Blocks',
  盖板: 'Lids',
  校准板: 'Calibration',
}
export const groupTitle = (group: string) => t(group, groups[group] ?? group)

const presetNames: Record<Preset, string> = {
  showcase: 'Showcase layout',
  full: 'Full layout',
  optics: 'Reader and stacker',
  vacuum: 'Vacuum and staging',
  empty: 'Clear deck and tools',
}
export const presetTitle = (p: Preset) => t(presets[p], presetNames[p])

// Each cell has less than 55 px for its caption. The full name is used for the selected item.
const parts: Record<string, [name: string, zh: string, en: string]> = {
  single50: ['1-channel 50 µL', '1 通道 · 50', '1 ch · 50'],
  single1000: ['1-channel 1000 µL', '1 通道 · 1000', '1 ch · 1000'],
  eight50: ['8-channel 50 µL', '8 通道 · 50', '8 ch · 50'],
  eight1000: ['8-channel 1000 µL', '8 通道 · 1000', '8 ch · 1000'],
  head200: ['96-channel 200 µL', '96 · 200', '96 ch · 200'],
  head1000: ['96-channel 1000 µL', '96 · 1000', '96 ch · 1000'],
  grip: ['Flex Gripper', '夹爪', 'Gripper'],
  hepa: ['HEPA / UV module', 'HEPA', 'HEPA'],
  rack: ['Empty tip rack', '空盒', 'Empty rack'],
  covered: ['Empty rack with lid', '带盖盒', 'Lidded'],
  adapter: ['Metal adapter', '适配器', 'Adapter'],
  lid: ['Tip rack lid', '枪头盒盖', 'Rack lid'],
  temperature: ['Temperature Module Gen 2', '温控', 'Temp'],
  shaker: ['Heater-Shaker Module', '振荡', 'Shaker'],
  magnetic: ['Magnetic Block', '磁力块', 'Magnet'],
  cycler: ['Thermocycler Gen 2', '热循环', 'Cycler'],
  reader: ['Absorbance Plate Reader', '读板仪', 'Reader'],
  stacker: ['Flex Stacker', '堆栈', 'Stacker'],
  vacuum: ['Vacuum Module', '真空', 'Vacuum'],
  vacuumShort: ['Vacuum · Short collar', '真空', 'Vacuum'],
  vacuumTall: ['Vacuum · Tall collar', '真空', 'Vacuum'],
  vacuumSpacerShort: ['Vacuum · Short spacer (legacy)', '真空', 'Vacuum'],
  vacuumSpacerTall: ['Vacuum · Tall spacer (legacy)', '真空', 'Vacuum'],
  trash: ['Trash bin', '废料桶', 'Trash'],
  chute: ['Waste chute', '废料槽', 'Chute'],
  chuteCovered: ['Covered waste chute', '带盖废料槽', 'Covered'],
  staging: ['Staging area', '扩展板', 'Staging'],
  chuteStaging: ['Staging area + waste chute', '扩展+槽', 'Stg + chute'],
  chuteStagingCovered: ['Staging + covered chute', '扩展+槽', 'Stg + chute'],
  stackerChute: ['Stacker + waste chute', '堆栈+槽', 'Stk + chute'],
  stackerChuteCovered: ['Stacker + covered chute', '堆栈+槽', 'Stk + chute'],
  stackerMagnetic: ['Stacker + magnetic block', '堆栈+磁', 'Stk + mag'],
  stagingMagnetic: ['Staging area + magnetic block', '扩展+磁', 'Stg + mag'],
}
for (const key of tips) {
  const size = key.split('-')[1].slice(0, -2)
  const filter = key.startsWith('filter')
  parts[key] = [
    (filter ? 'Filtered' : 'Standard') + ' · ' + size + ' µL',
    (filter ? '滤' : '盒') + size,
    (filter ? 'Filt ' : 'Tip ') + size,
  ]
}

const wareTypes: Record<string, string> = {
  孔板: 'Plate',
  管架: 'Tube rack',
  储液槽: 'Reservoir',
  适配器: 'Adapter',
  铝块: 'Block',
  盖板: 'Lid',
  校准板: 'Cal. plate',
}

export function shortName(key: string) {
  const item = parts[key]
  if (item) return t(item[1], item[2])
  const group = category(key)
  return t(group, wareTypes[group] ?? groupTitle(group))
}

// Stock labels retain the full English reference names for accessible controls.
// The compact variants only affect painted text.
const captions: Record<string, string> = {
  corning_384_wellplate_112ul_flat: 'Corning 384 · 112 µL',
  corning_96_wellplate_330ul: 'Corning 96 · 330 µL',
  corning_96_wellplate_360ul_flat: 'Corning 96 · 360 µL',
  nest_96_wellplate_2ml_deep: 'NEST 96 deep · 2 mL',
  nest_96_wellplate_100ul_pcr_full_skirt: 'NEST 96 PCR · 100 µL',
  nest_96_wellplate_200ul_flat: 'NEST 96 flat · 200 µL',
  opentrons_96_wellplate_200ul_pcr_full_skirt: 'Tough 96 PCR · 200 µL',
  biorad_384_wellplate_50ul: 'Bio-Rad 384 · 50 µL',
  biorad_96_wellplate_200ul_pcr: 'Bio-Rad 96 PCR · 200 µL',
  'corning_12_wellplate_6.9ml_flat': 'Corning 12 · 6.9 mL',
  'corning_24_wellplate_3.4ml_flat': 'Corning 24 · 3.4 mL',
  'corning_48_wellplate_1.6ml_flat': 'Corning 48 · 1.6 mL',
  'corning_6_wellplate_16.8ml_flat': 'Corning 6 · 16.8 mL',
  corning_falcon_384_wellplate_130ul_flat: 'Falcon 384 · 130 µL',
  eppendorf_96_wellplate_1000ul: 'Eppendorf 96 · 1 mL',
  eppendorf_96_wellplate_150ul: 'Eppendorf 96 · 150 µL',
  eppendorf_96_wellplate_500ul: 'Eppendorf 96 · 500 µL',
  greiner_96_wellplate_340ul_chimney: 'Greiner 96 · 340 µL',
  'nest_24_wellplate_10.4ml': 'NEST 24 · 10.4 mL',
  'usascientific_96_wellplate_2.4ml_deep': 'USA 96 deep · 2.4 mL',
  nest_1_reservoir_195ml: 'NEST 1 · 195 mL',
  nest_12_reservoir_15ml: 'NEST 12 · 15 mL',
  nest_8_reservoir_22ml: 'NEST 8 · 22 mL',
  opentrons_tough_12_reservoir_22ml: 'Tough 12 · 22 mL',
  nest_1_reservoir_290ml: 'NEST 1 · 290 mL',
  nest_12_reservoir_22ml: 'NEST 12 · 22 mL',
  opentrons_tough_1_reservoir_300ml: 'Tough 1 · 300 mL',
  opentrons_tough_4_reservoir_72ml: 'Tough 4 · 72 mL',
  usascientific_12_reservoir_22ml: 'USA 12 · 22 mL',
  'opentrons_24_tuberack_eppendorf_1.5ml_safelock_snapcap': 'Eppendorf 24 · 1.5 mL',
  opentrons_10_tuberack_falcon_4x50ml_6x15ml_conical: 'Falcon 10 · 15/50 mL',
  opentrons_10_tuberack_nest_4x50ml_6x15ml_conical: 'NEST 10 · 15/50 mL',
  opentrons_15_tuberack_falcon_15ml_conical: 'Falcon 15 · 15 mL',
  opentrons_15_tuberack_nest_15ml_conical: 'NEST 15 · 15 mL',
  opentrons_24_tuberack_eppendorf_2ml_safelock_snapcap: 'Eppendorf 24 · 2 mL',
  'opentrons_24_tuberack_nest_0.5ml_screwcap': 'NEST 24 · 0.5 mL',
  'opentrons_24_tuberack_nest_1.5ml_snapcap': 'NEST 24 · 1.5 mL',
  opentrons_24_tuberack_nest_2ml_snapcap: 'NEST 24 · 2 mL',
  opentrons_6_tuberack_falcon_50ml_conical: 'Falcon 6 · 50 mL',
  opentrons_6_tuberack_nest_50ml_conical: 'NEST 6 · 50 mL',
  opentrons_96_deep_well_adapter: 'Shaker · 96 deep well',
  opentrons_96_deep_well_temp_mod_adapter: 'Temp · 96 deep well',
  opentrons_96_flat_bottom_adapter: 'Shaker · 96 flat bottom',
  opentrons_96_pcr_adapter: 'Shaker · 96 PCR',
  opentrons_universal_flat_adapter: 'Shaker · Universal flat',
  opentrons_universal_flat_adapter_type_b: 'Shaker · Universal flat B',
  opentrons_flex_deck_riser: 'Flex Deck Riser',
  ev_resin_tips_flex_short_adapter: 'EV · Short adapter',
  ev_resin_tips_flex_tall_adapter: 'EV · Tall adapter',
  ev_resin_tips_flex_96_labware: 'EV · 96 top adapter',
  opentrons_12_well_aluminumblock_tough_22ml: 'Tough 12 · 22 mL',
  opentrons_24_aluminumblock_nest_2ml_snapcap: 'NEST 24 · 2 mL',
  'opentrons_40_aluminumblock_eppendorf_24x2ml_safelock_snapcap_generic_16x0.2ml_pcr_strip':
    '40 wells · 24 + 16 PCR',
  opentrons_96_well_aluminum_block: '96-well aluminum block',
  opentrons_aluminum_flat_bottom_plate: 'Flat aluminum plate',
  corning_96_wellplate_360ul_lid: 'Corning 96 · 360 µL lid',
  opentrons_tough_pcr_auto_sealing_lid: 'Tough PCR auto-sealing lid',
  opentrons_tough_universal_lid: 'Tough Universal Lid',
  opentrons_calibration_adapter_heatershaker_module: 'Heater-Shaker calibration',
  opentrons_calibration_adapter_temperature_module: 'Temperature calibration',
  opentrons_calibration_adapter_thermocycler_module: 'Thermocycler calibration',
}
export function partName(key: string, language: Locale = locale()) {
  const name = parts[key]?.[0] ?? wares.get(key)?.label ?? key
  return language === 'zh-CN' ? labels[key] ?? name : name
}
export function partCaption(key: string) {
  return t(labels[key], captions[key] ?? partName(key))
}

const messages: Record<string, string> = {
  已放到工作台: 'Placed on the workbench',
  已从工作台装入: 'Placed on the deck',
  已从甲板取回: 'Returned to the workbench',
  已退回部件库: 'Returned to the library',
  已调整交接顺序: 'Hand-off order updated',
  已载入工作台示例: 'Workbench example loaded',
  桌面位置不可用: 'Workbench position unavailable',
  无法取回该部件: 'Cannot retrieve this item',
  物件已经装入设备: 'This item is already installed',
  请先将物件放到台面: 'Bring the item to the workbench first',
  固定物件无法插队: 'Pinned items stay in place',
  交接物件不能退回部件库: 'Hand-offs cannot be returned to the library',
  配置已更新: 'Setup updated',
  已撤销: 'Change undone',
  已重做: 'Change redone',
  已移动到所选空位: 'Moved to the selected position',
  已恢复空载: 'Deck and tools cleared',
  部件已移除: 'Part removed',
  已恢复保存的配置: 'Saved layout restored',
  '配置未更新，请重试': 'Setup unchanged. Try again.',
  已保存到此浏览器: 'Layout saved in this browser',
  此浏览器尚无保存的配置: 'No saved layout in this browser',
  配置文件过大: 'Layout file is too large',
  无法读取配置文件: 'Could not read the layout file',
  '本地存储不可用，请使用导入或导出': 'Storage unavailable. Use import or export.',
  '环境加载失败，已保留原场景，请重试': 'Could not load the new scene. Current scene kept.',
  找不到该安装位置: 'Mounting position unavailable',
  配置文件无效: 'Invalid layout file',
  找不到该配置: 'Layout unavailable',
  配置文件解析失败: 'Could not parse the layout file',
  配置文件版本不匹配: 'Incompatible layout file version',
  该位置与所选部件不兼容: 'Part does not fit this position',
  原位置没有可移动的部件: 'No movable part at the original position',
  '目标位置已占用，请选择空位': 'Position occupied. Choose an empty position.',
  目标位置已占用: 'Position occupied',
  未知的配置操作: 'Unknown setup action',
  '主机显示面缺失，请检查模型版本。': 'Screen missing. Check the model version.',
}
for (const p of Object.keys(presets) as Preset[])
  messages['已载入' + presets[p]] = presetNames[p] + ' loaded'

const labIntro = [
  ['左侧摇杆走动 · 滑动转头 · 轻点操作', 'Stick to walk · Drag to look · Tap to use'],
  ['WASD 移动 · V 鼠标漫游 · 4 看屏', 'WASD to walk · V for mouse look · 4 for screen'],
]
const localFeedback = [
  [outOfReach, 'Too far away. Walk closer to the touchscreen.'],
  [screenBlocked, 'Display obstructed. Move to the front of the robot.'],
  [screenAdjust, 'Adjusting your position. Tap again when you stop.'],
  [screenReady, 'Tap the touchscreen again after moving closer.'],
  ...labIntro,
  ['请先完成或退出安装向导', 'Finish or exit the wizard first'],
  ['安装未完成，已保留原配置', 'Installation interrupted. Layout unchanged.'],
  ['未能保存安装，已恢复原配置', 'Unable to save. Previous layout restored.'],
  ['浏览器未接管鼠标，可按住拖动转头', 'Mouse capture unavailable. Drag to look around.'],
  ['浏览器未允许全屏，可继续在窗口中操作', 'Full screen unavailable. Continue in this window.'],
  ['请用浏览器退出全屏', 'Use the browser to exit full screen'],
]
export const isLabIntro = (message: string) => labIntro.some((row) => row.includes(message))

// Runtime validation stays independent of the active UI language.
export function sceneMessage(message: string, language: Locale = locale()) {
  for (const [zh, en] of localFeedback) {
    if (message === zh || message === en) return language === 'zh-CN' ? zh : en
  }
  if (language === 'zh-CN' || !message) return message
  if (Object.hasOwn(messages, message)) return messages[message]
  const reserved = message.match(/^位置已被 (.+) 占用$/)
  if (reserved) return 'Position reserved by ' + (slots[reserved[1]] ?? reserved[1])
  const primary = message.match(/^主位置 (.+) 已占用$/)
  if (primary) return 'Primary position already occupied · ' + (slots[primary[1]] ?? primary[1])
  const match = message.match(/^(.+) 与所选部件不兼容$/)
  if (match) return 'Part does not fit ' + (slots[match[1]] ?? match[1])
  const model = message.match(/^未能加载模型 (.+)，请检查本地模型包。$/)
  if (model) return 'Could not load ' + model[1] + '. Check the model files.'
  const asset = message.match(/^无法加载场景文件 (.+)$/)
  if (asset) return 'Could not load ' + asset[1]
  return /[\u4e00-\u9fff]/.test(message) ? 'Could not update setup. Try again.' : message
}
