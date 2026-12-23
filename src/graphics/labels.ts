import { t } from '../i18n.ts'
import { schema, presetNames, type Parameter, type Preset, type Values } from './settings.ts'

const titles: Record<Parameter, string> = {
  scale: 'Render scale',
  msaa: 'MSAA',
  fxaa: 'FXAA',
  ao: 'Ambient occlusion',
  dof: 'Depth of field',
  reflection: 'Table reflections',
  shadow: 'Key shadows',
  exposure: 'Exposure',
  grain: 'Surface grain',
  anisotropy: 'Filtering',
  fps: 'FPS limit',
  peripherals: 'Accessories and cables',
}
const title = (k: Parameter) => t(schema[k].title, titles[k])
const english: Record<Preset, string> = {
  low: 'Low',
  balanced: 'Balanced',
  high: 'High',
  ultra: 'Ultra',
  custom: 'Custom',
}
const presetLabel = (id: Preset) => t(presetNames[id], english[id])

function label(k: Parameter, v: Values[Parameter]) {
  if (typeof v === 'boolean') return v ? t('开', 'On') : t('关', 'Off')
  if (k === 'fps') return v ? String(v) : t('不限帧', 'Uncapped')
  if (k === 'msaa' || k === 'anisotropy') return v ? v + '×' : t('关', 'Off')
  if (k === 'scale' && !v) return t('按屏幕', 'Display')
  if (k === 'shadow') return String(v)
  return v + '%'
}
export { title, presetLabel, label }
