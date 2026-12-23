import { decodeValues, defaults, isTier, presets, presetValues, type Settings } from './settings.ts'

export const modes = ['show','lab','replay'] as const
export type GraphicsMode = typeof modes[number]
export type ModeSettings = Record<GraphicsMode,Settings>
export const modeFormat = 'flex-settings/2'

export function modeDefaults(): ModeSettings {
  return {
    show: {...presets.ultra, preset:'ultra', fps:30},
    lab: {...defaults},
    replay: {...presets.balanced, preset:'balanced', fps:30},
  }
}

export function migrateModes(global?:Settings, replay?:unknown):ModeSettings {
  const result = global ? {show:{...global},lab:{...global},replay:{...global}} : modeDefaults()
  if (isTier(replay)) result.replay={...presetValues(replay,result.replay),preset:replay}
  return result
}

export function decodeModes(input:unknown):ModeSettings {
  if (!input || typeof input!=='object' || Object.keys(input).length!==modes.length ||
      !modes.every(mode=>Object.hasOwn(input,mode))) throw Error('Invalid graphics modes')
  const raw=input as Record<GraphicsMode,unknown>
  return {show:decodeValues(raw.show),lab:decodeValues(raw.lab),replay:decodeValues(raw.replay)}
}
