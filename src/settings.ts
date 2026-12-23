import { createGraphics } from './graphics/controller.ts'
import {
  decode as decodeLegacy,
  decodeValues,
  defaults,
  format as oldFormat,
  policy,
  type Capabilities,
  type Effective,
  type Profile,
  type Settings as GraphicsSettings,
  type Viewport,
} from './graphics/settings.ts'
import { browserLocale, type Locale } from './i18n.ts'

export const format = 'flex-settings/1'
export const maxSettingsBytes = 8192
type Store = Pick<Storage, 'getItem' | 'setItem'>
const cameraDefaults = {
  orbitDampingMs: 85,
  orbitRotation: 100,
  orbitZoom: 100,
  walkSpeed: 100,
  lookSpeed: 100,
}
const presenceDefaults = {
  bodyVisible: true,
  armSwing: true,
  operationHints: true,
  directionHints: true,
  cueSound: true,
  manualActions: true,
  objectHighlights: true,
  bendAssist: true,
  actionSounds: true,
  ambientSounds: true,
}
export type PresenceOption = keyof typeof presenceDefaults
const replayDefaults = {
  replayDiagnostics: true,
  replaySceneHints: true,
  replayMarkers: true,
  liquidInspection: false,
}
export type ReplayOption = keyof typeof replayDefaults
export const defaultSoundVolume = 70
export type General = typeof cameraDefaults &
  typeof replayDefaults &
  typeof presenceDefaults & {
    soundVolume: number
    language: 'auto' | Locale
    deviceLanguage: 'follow' | Locale
    environment: 'show' | 'lab'
    camera: 0 | 1 | 2 | 3
    eyeHeight: number
    headBob: boolean
    mouseLook: 'capture' | 'drag'
    showFps: boolean
    fpsDetail: boolean
  }
type Settings = { general: General; graphics: GraphicsSettings }
const initial: General = {
  ...cameraDefaults,
  ...presenceDefaults,
  ...replayDefaults,
  soundVolume: defaultSoundVolume,
  language: 'en-US',
  deviceLanguage: 'follow',
  environment: 'show',
  camera: 0,
  eyeHeight: 157,
  headBob: true,
  mouseLook: 'capture',
  showFps: true,
  fpsDetail: false,
}
export const scenes = {
  showcase: { environment: 'show', camera: 0 },
  deck: { environment: 'lab', camera: 2 },
  display: { environment: 'lab', camera: 3 },
} as const

// Read the retired installation camera field from older files only.
function validate(g: General & { installationView?: string; runStrategy?: string }): General {
  if (
    !g ||
    Object.keys(g).some((key) => key !== 'installationView' && key !== 'runStrategy' && !Object.hasOwn(initial, key)) ||
    ('runStrategy' in g && !['simulate', 'verify'].includes(g.runStrategy ?? '')) ||
    ('installationView' in g && !['guided', 'free'].includes(g.installationView ?? '')) ||
    (Object.keys(cameraDefaults) as (keyof typeof cameraDefaults)[]).some((key) => {
      if (!(key in g)) return false
      const value = g[key]
      return (
        !Number.isInteger(value) ||
        (key === 'orbitDampingMs' ? value < 0 || value > 180 : value < 50 || value > 150)
      )
    }) ||
    (Object.keys(presenceDefaults) as PresenceOption[]).some(
      (key) => key in g && typeof g[key] !== 'boolean',
    ) ||
    (Object.keys(replayDefaults) as ReplayOption[]).some(
      (key) => key in g && typeof g[key] !== 'boolean',
    ) ||
    ('soundVolume' in g &&
      (!Number.isInteger(g.soundVolume) || g.soundVolume < 0 || g.soundVolume > 100)) ||
    ('eyeHeight' in g && (!Number.isInteger(g.eyeHeight) || g.eyeHeight < 140 || g.eyeHeight > 185)) ||
    ('headBob' in g && typeof g.headBob !== 'boolean') ||
    ('fpsDetail' in g && typeof g.fpsDetail !== 'boolean') ||
    ('showFps' in g && typeof g.showFps !== 'boolean') ||
    ('mouseLook' in g && !['capture', 'drag'].includes(g.mouseLook)) ||
    !['auto', 'zh-CN', 'en-US'].includes(g.language) ||
    !['follow', 'zh-CN', 'en-US'].includes(g.deviceLanguage) ||
    !['show', 'lab'].includes(g.environment) ||
    ![0, 1, 2, 3].includes(g.camera)
  )
    throw new Error('Invalid general settings')
  return {
    orbitDampingMs: g.orbitDampingMs ?? initial.orbitDampingMs,
    orbitRotation: g.orbitRotation ?? initial.orbitRotation,
    orbitZoom: g.orbitZoom ?? initial.orbitZoom,
    walkSpeed: g.walkSpeed ?? initial.walkSpeed,
    lookSpeed: g.lookSpeed ?? initial.lookSpeed,
    bodyVisible: g.bodyVisible ?? initial.bodyVisible,
    armSwing: g.armSwing ?? initial.armSwing,
    operationHints: g.operationHints ?? initial.operationHints,
    directionHints: g.directionHints ?? initial.directionHints,
    cueSound: g.cueSound ?? initial.cueSound,
    manualActions: g.manualActions ?? initial.manualActions,
    objectHighlights: g.objectHighlights ?? initial.objectHighlights,
    bendAssist: g.bendAssist ?? initial.bendAssist,
    actionSounds: g.actionSounds ?? initial.actionSounds,
    ambientSounds: g.ambientSounds ?? initial.ambientSounds,
    replayDiagnostics: g.replayDiagnostics ?? initial.replayDiagnostics,
    replaySceneHints: g.replaySceneHints ?? initial.replaySceneHints,
    replayMarkers: g.replayMarkers ?? initial.replayMarkers,
    liquidInspection: g.liquidInspection ?? initial.liquidInspection,
    soundVolume: g.soundVolume ?? initial.soundVolume,
    language: g.language,
    deviceLanguage: g.deviceLanguage,
    environment: g.environment,
    camera: g.camera,
    eyeHeight: g.eyeHeight ?? initial.eyeHeight,
    headBob: g.headBob ?? initial.headBob,
    mouseLook: g.mouseLook ?? initial.mouseLook,
    showFps: g.showFps ?? initial.showFps,
    fpsDetail: g.fpsDetail ?? initial.fpsDetail,
  }
}

export function resolveGeneral(g: General, browser: string) {
  const language = g.language === 'auto' ? browserLocale(browser) : g.language
  return { ...g, language, deviceLanguage: g.deviceLanguage === 'follow' ? language : g.deviceLanguage }
}

function decode(text: string, current: General, advanced: boolean) {
  if (text.length > maxSettingsBytes) throw new Error('Settings file too large')
  const doc = JSON.parse(text)
  const legacy = doc?.format === oldFormat
  if (
    !legacy &&
    (doc?.format !== format ||
      Object.keys(doc).length !== 2 ||
      !doc.settings ||
      Object.keys(doc.settings).length !== 2)
  )
    throw new Error('Invalid settings')
  const general = legacy ? { ...current } : validate(doc.settings.general)
  const graphics = legacy ? decodeLegacy(text) : decodeValues(doc.settings.graphics)
  if (!advanced && graphics.preset === 'custom') throw new Error('Unsupported preset')
  return { general, graphics, legacy }
}

export type Notice =
  | 'saved'
  | 'default'
  | 'changed'
  | 'migrated'
  | 'restored'
  | 'reset'
  | 'imported'
  | 'graphicsOnly'
  | 'empty'
  | 'readError'
  | 'writeError'
  | 'badFile'
  | 'badStorage'
  | 'exported'
  | 'tooLarge'
  | 'failed'
  | 'startupFallback'
const encode = (settings: Settings) => JSON.stringify({ format, settings })

// One explicit save covers general and graphics choices. Device assembly stays independent.
export function createPreferences(
  profile: Profile,
  caps: Capabilities,
  view: Viewport,
  applyGraphics: (value: Effective) => void,
  applyGeneral: (g: ReturnType<typeof resolveGeneral>) => void,
  browser: string,
  storage: () => Store = () => window.localStorage,
) {
  const platform = policy(profile)
  const key = 'flex-simulator.settings.v1.' + profile
  const oldKey = 'flex-simulator.graphics.v1.' + profile
  let general = { ...initial }
  let saved = ''
  let notice: Notice | undefined
  let noticeAt = ''
  function read() {
    if (!platform.panel) return
    let text
    try {
      const store = storage()
      text = store.getItem(key) ?? store.getItem(oldKey)
    } catch {
      notice = 'readError'
      return
    }
    if (text === null) {
      notice = 'empty'
      return
    }
    try {
      return decode(text, general, platform.advanced)
    } catch {
      notice = 'badStorage'
      return
    }
  }
  const starting = read()
  if (starting) general = starting.general
  if (notice === 'empty') notice = undefined
  const graphics = createGraphics(profile, caps, view, applyGraphics, starting?.graphics)
  const getSettings = (): Settings => ({ general: { ...general }, graphics: graphics.getSettings() })
  const exportJSON = () => encode(getSettings())
  const effective = () => resolveGeneral(general, browser)
  const report = (message: Notice) => {
    notice = message
    noticeAt = exportJSON()
  }
  if (starting?.legacy) report('migrated')
  else if (starting) saved = exportJSON()
  else if (notice) noticeAt = exportJSON()
  function apply(next: Settings) {
    if (!platform.panel) throw new Error('Settings are managed')
    const previous = getSettings()
    // Validate the complete file before entering this commit. Keep the previous
    // language and startup choices if a render target cannot be allocated.
    graphics.replace(next.graphics)
    try {
      general = next.general
      applyGeneral(effective())
    } catch (e) {
      general = previous.general
      graphics.replace(previous.graphics)
      applyGeneral(effective())
      throw e
    }
  }
  function setGeneral(patch: Partial<General>) {
    if (!platform.panel) throw new Error('Settings are managed')
    const next = validate({ ...general, ...patch })
    const previous = general
    general = next
    notice = undefined
    try {
      applyGeneral(effective())
    } catch (error) {
      general = previous
      applyGeneral(effective())
      throw error
    }
  }
  return {
    graphics,
    getSettings,
    exportJSON,
    setGeneral,
    report,
    getEffectiveSettings: () => ({ general: effective(), graphics: graphics.getEffectiveSettings() }),
    get status(): Notice {
      const now = exportJSON()
      if (notice && noticeAt === now) return notice
      if (now === saved) return 'saved'
      return !saved && now === encode({ general: initial, graphics: defaults }) ? 'default' : 'changed'
    },
    setDeviceLanguage(language: Locale) {
      // A selection made on the virtual screen is an explicit override,
      // even when it happens to match the outer interface.
      if (!platform.panel) {
        general = { ...general, deviceLanguage: language }
        applyGeneral(effective())
      } else setGeneral({ deviceLanguage: language })
    },
    save() {
      if (!platform.panel) return false
      try {
        const next = exportJSON()
        storage().setItem(key, next)
        saved = next
        report('saved')
        return true
      } catch {
        report('writeError')
        return false
      }
    },
    load() {
      const next = read()
      if (!next) {
        noticeAt = exportJSON()
        return false
      }
      try {
        apply(next)
        if (!next.legacy) saved = exportJSON()
        report(next.legacy ? 'migrated' : 'restored')
        return true
      } catch {
        report('badStorage')
        return false
      }
    },
    reset() {
      apply({ general: { ...initial }, graphics: { ...defaults } })
      report('reset')
    },
    importJSON(text: string) {
      const next = decode(text, general, platform.advanced)
      apply(next)
      report(next.legacy ? 'graphicsOnly' : 'imported')
    },
  }
}
export type Preferences = ReturnType<typeof createPreferences>
