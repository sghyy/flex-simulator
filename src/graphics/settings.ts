// Preferences describe intent. A preset is resolved again on the receiving device.
export const schema = {
  scale: { title: '渲染比例', options: [0, 75, 100, 125, 150, 200], apply: 'resize' },
  msaa: { title: '多重采样', options: [0, 2, 4, 8], apply: 'target' },
  fxaa: { title: 'FXAA', options: [false, true], apply: 'pass' },
  ao: { title: '环境遮蔽', options: [false, true], apply: 'pass' },
  dof: { title: '远景虚化', options: [false, true], apply: 'pass' },
  reflection: { title: '台面反射', options: [false, true], apply: 'scene' },
  shadow: { title: '主灯阴影', options: [1024, 2048, 4096], apply: 'shadow' },
  exposure: { title: '场景曝光', options: [80, 90, 100, 110, 120], apply: 'scene' },
  grain: { title: '表面微纹', options: [0, 50, 100, 150], apply: 'material' },
  anisotropy: { title: '微纹过滤', options: [1, 2, 4, 8, 16], apply: 'material' },
  fps: { title: '帧率上限', options: [0, 30, 60, 90, 120], apply: 'scheduler' },
  peripherals: { title: '外接配件与线缆', options: [false, true], apply: 'scene' },
} as const
export type Parameter = keyof typeof schema
export type Values = { [K in Parameter]: (typeof schema)[K]['options'][number] }
export const parameters = Object.keys(schema) as Parameter[]
export const presetNames = {
  auto: '自动',
  low: '流畅',
  balanced: '均衡',
  high: '高',
  ultra: '极致',
  custom: '自定义',
}
export type Preset = keyof typeof presetNames
export type Tier = Exclude<Preset, 'custom' | 'auto'>
export type Settings = Values & { preset: Preset }
const high: Values = {
  scale: 0,
  msaa: 4,
  fxaa: true,
  ao: true,
  dof: true,
  reflection: true,
  shadow: 2048,
  exposure: 100,
  grain: 100,
  anisotropy: 4,
  fps: 0,
  peripherals: true,
}
export const presets: Record<Tier, Values> = {
  low: {
    ...high,
    scale: 75,
    msaa: 0,
    ao: false,
    dof: false,
    reflection: false,
    shadow: 1024,
    anisotropy: 1,
  },
  balanced: { ...high, scale: 100, msaa: 2, dof: false, reflection: false, anisotropy: 2 },
  high,
  ultra: { ...high, scale: 200, msaa: 8, shadow: 4096, anisotropy: 16 },
}
export const defaults: Settings = { ...high, preset: 'auto' }
// Keep these user choices when changing tiers or editing a tier as a custom preset.
export const independent: readonly Parameter[] = ['fps', 'exposure', 'grain', 'peripherals']
function tierValues(tier: Tier | 'auto', autoCaps?: Capabilities): Values {
  const result = { ...(tier === 'auto' ? high : presets[tier]) }
  // Spend the first automatic reduction on lighting and lens effects.
  // Dropping from 4x to 2x can silently mean zero samples on hardware
  // advertising only 4x. Explicit presets and small GPUs stay unchanged.
  if (autoCaps && tier === 'balanced' && initialTier(autoCaps) === 'high') {
    result.scale = high.scale
    result.msaa = high.msaa
    result.ao = false
  }
  return result
}
export function presetValues(tier: Tier | 'auto', current: Values, autoCaps?: Capabilities): Values {
  const result = tierValues(tier, autoCaps)
  for (const k of independent) Object.assign(result, { [k]: current[k] })
  return result
}
export const isTier = (value: unknown): value is Tier =>
  typeof value === 'string' && Object.hasOwn(presets, value)
export const validValue = (key: Parameter, value: unknown) =>
  Object.hasOwn(schema, key) && schema[key].options.some((option) => option === value)

// 'managed' is a headless presentation policy. Desktop is a policy template,
// not a promise of native APIs in a browser.
export type Profile = 'developer' | 'web' | 'desktop' | 'managed'
export type Rule = 'user' | 'automatic' | 'fixed'
export function policy(profile: Profile) {
  const rules = {} as Record<Parameter, Rule>
  for (const k of parameters) {
    if (profile === 'developer') rules[k] = 'user'
    else if (k === 'grain' || (k === 'exposure' && profile !== 'desktop')) rules[k] = 'fixed'
    else if (profile === 'desktop' || (profile === 'web' && (k === 'fps' || k === 'peripherals')))
      rules[k] = 'user'
    else rules[k] = 'automatic'
  }
  return {
    profile,
    rules,
    panel: profile !== 'managed',
    advanced: profile === 'developer' || profile === 'desktop',
  }
}
export type Policy = ReturnType<typeof policy>
export type Capabilities = {
  hdr: boolean
  samples: number[]
  nativeSamples: number
  maxSize: number
  maxAnisotropy: number
  limited: boolean
}
export type Viewport = { width: number; height: number; dpr: number }
export type Effective = Omit<Values, 'scale'> & {
  preset: Tier | 'custom'
  scale: number
  width: number
  height: number
  pixelRatio: number
  renderScale: number
  limits: string[]
}
export function initialTier(c: Capabilities): Tier {
  if (!c.hdr || c.maxSize < 4096) return 'low'
  return c.limited || !c.samples.some((x) => x >= 4) ? 'balanced' : 'high'
}
export function available(c: Capabilities, key: Parameter, v: number | boolean) {
  if (key === 'msaa') return c.hdr && (v === 0 || c.samples.includes(Number(v)))
  if (key === 'anisotropy') return Number(v) <= c.maxAnisotropy
  if (key === 'shadow') return Number(v) <= c.maxSize
  if (['ao', 'dof', 'reflection', 'fxaa'].includes(key)) return c.hdr
  return true
}
export function resolveSettings(
  s: Settings,
  p: Policy,
  c: Capabilities,
  view: Viewport,
  auto: Tier,
): Effective {
  const preset = !p.panel || s.preset === 'auto' || (!p.advanced && s.preset === 'custom') ? auto : s.preset
  const q = tierValues(preset === 'custom' ? auto : preset, s.preset === 'auto' ? c : undefined)
  for (const k of parameters) {
    const manual = preset === 'custom' || independent.includes(k)
    if (p.rules[k] === 'fixed') Object.assign(q, { [k]: defaults[k] })
    else if (p.rules[k] === 'user' && manual) Object.assign(q, { [k]: s[k] })
  }
  const limits: string[] = []
  if (!c.hdr) limits.push('使用浏览器基础绘制')
  for (const k of ['msaa', 'anisotropy', 'shadow'] as const) {
    const allowed = schema[k].options.filter((n) => n <= q[k] && available(c, k, n))
    const value = allowed.at(-1) ?? 0
    if (value !== q[k] && (k !== 'msaa' || c.hdr)) limits.push(schema[k].title + '受限')
    Object.assign(q, { [k]: value })
  }
  if (!c.hdr) q.ao = q.dof = q.reflection = q.fxaa = false
  const w = Math.max(view.width, 1),
    h = Math.max(view.height, 1)
  // Set a finite budget even for imported profiles on large external displays.
  const target = q.scale ? q.scale / 100 : Math.min(2, Math.max(1.35, view.dpr))
  const budget = c.limited ? 2304000 : q.msaa >= 8 ? 3550000 : 4608000
  const bound = Math.min(Math.sqrt(budget / (w * h)), c.maxSize / w, c.maxSize / h)
  const ratio = Math.min(target, bound)
  if (ratio < target - 0.0001) limits.push('分辨率受限')
  // On the floating-point path the UI can stay native at low scene scales.
  const pixelRatio = c.hdr ? Math.min(bound, Math.max(1, ratio)) : ratio
  const renderScale = Math.min(1, ratio / pixelRatio)
  const width = Math.max(1, Math.floor(Math.floor(w * pixelRatio) * renderScale))
  const height = Math.max(1, Math.floor(Math.floor(h * pixelRatio) * renderScale))
  return { ...q, preset, scale: Math.round(ratio * 100), pixelRatio, renderScale, width, height, limits }
}

export const format = 'flex-graphics/1'
export function decode(text: string): Settings {
  if (text.length > 8192) throw new Error('画质文件过大')
  let doc
  try {
    doc = JSON.parse(text)
  } catch {
    throw new Error('画质文件不是有效的 JSON')
  }
  if (doc?.format !== format || Object.keys(doc).length !== 2) throw new Error('画质文件版本不匹配')
  return decodeValues(doc.settings)
}

// Validate both the original graphics document and the graphics section of a settings file.
export function decodeValues(value: unknown): Settings {
  // Both v1 formats predate the scene visibility switch. Only that field may be missing.
  const obj = { peripherals: defaults.peripherals, ...(value as Partial<Settings>) } as Settings
  if (
    typeof obj.preset !== 'string' ||
    !Object.hasOwn(presetNames, obj.preset) ||
    Object.keys(obj).length !== parameters.length + 1 ||
    !parameters.every((k) => validValue(k, obj[k]))
  )
    throw new Error('画质文件版本或参数不匹配')
  // Named profiles are defined by this build, including after an upgrade.
  // Match the order used when editing in memory, since save status compares the encoded file.
  if (obj.preset === 'custom') return { ...high, ...obj }
  return { ...presetValues(obj.preset, obj), preset: obj.preset }
}
