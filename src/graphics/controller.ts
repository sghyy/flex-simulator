import {
  available,
  defaults,
  independent,
  initialTier,
  isTier,
  policy,
  presets,
  presetValues,
  resolveSettings,
  validValue,
  type Capabilities,
  type Effective,
  type Parameter,
  type Profile,
  type Settings,
  type Values,
  type Viewport,
  type Tier,
} from './settings.ts'
import { slowFrames } from './timing.ts'

export function createGraphics(
  profile: Profile,
  capabilities: Capabilities,
  view: Viewport,
  apply: (value: Effective) => void,
  initial: Settings = defaults,
) {
  const platform = policy(profile)
  const history = slowFrames()
  let caps = capabilities
  let installing = false
  let inLab = false
  let replay: Tier | 'inherit' | undefined
  let tier = initialTier(caps)
  let settings: Settings = { ...initial }
  let effective = resolveSettings(settings, platform, caps, view, tier)
  // A playback override is local to the viewer. Saving or exporting global
  // preferences must never copy the effective replay preset into the profile.
  function resolve(next:Settings, choice = replay) {
    const intent = choice && choice !== 'inherit' ? {...next,preset:choice} : next
    const e = resolveSettings(intent, platform, caps, view, tier)
    if (choice) {
      e.reflection = false
      e.peripherals = false
      e.dof = false
    }
    return e
  }
  function install(next: Settings) {
    const e = resolve(next)
    // Lab equipment stays visible during every interaction. Keep these
    // overrides out of the user's saved showroom preferences.
    if (inLab) {
      e.dof = false
      e.peripherals = true
    }
    const previous = settings,
      old = effective
    effective = e
    settings = next
    try {
      apply(e)
    } catch (error) {
      effective = old
      settings = previous
      apply(old)
      throw error
    }
  }
  function accept(next: Settings) {
    if (!platform.panel || (!platform.advanced && next.preset === 'custom'))
      throw new Error('此平台不支持自定义方案')
    install(next)
    history.clear()
  }
  return {
    platform,
    getReplayQuality: () => replay,
    previewReplayQuality: (choice: Tier | 'inherit') => resolve(settings,choice),
    setReplayQuality(choice: Tier | 'inherit') {
      if (choice !== 'inherit' && (!platform.panel || !isTier(choice))) throw Error('Invalid playback quality')
      if (choice === replay) return
      const before = replay
      replay = choice
      try { install(settings) }
      catch (error) { replay = before; throw error }
      history.clear()
    },
    isLaboratory: () => inLab,
    setLaboratory(active: boolean) {
      if (inLab === active) return
      inLab = active
      history.clear()
      try {
        install(settings)
      } catch (error) {
        inLab = !active
        throw error
      }
    },
    getSettings: () => ({ ...settings }),
    getCapabilities: () => ({ ...caps, samples: [...caps.samples] }),
    getEffectiveSettings: () => ({ ...effective, limits: [...effective.limits] }),
    replace: accept,
    supports: (k: Parameter, value: number | boolean) => available(caps, k, value),
    resize(v: Viewport, current?: Capabilities) {
      view = v
      if (current) {
        caps = current
        tier = initialTier(caps)
      }
      history.clear()
      install(settings)
    },
    setPreset(id: keyof typeof presets) {
      if (!isTier(id)) throw new Error('未知画质预设')
      accept({ ...presetValues(id, settings), preset: id })
    },
    set<K extends Parameter>(k: K, value: Values[K]) {
      if (!validValue(k, value) || platform.rules[k] !== 'user') throw new Error('当前平台无法设置此参数')
      const next: Settings =
        independent.includes(k) || settings.preset === 'custom'
          ? { ...settings }
          : {
              ...presetValues(settings.preset, settings),
              preset: 'custom',
            }
      Object.assign(next, { [k]: value })
      accept(next)
    },
    // Low frame rates can prompt the user once per session.
    setInstalling(active: boolean) {
      if (installing === active) return
      installing = active
      history.clear()
    },
    sample(ms: number) {
      return !installing && effective.preset !== 'low' && history.push(ms)
    },
    metrics: { fps: 0, ms: 0, draws: 0, triangles: 0 },
  }
}
export type Graphics = ReturnType<typeof createGraphics>
