import { indicatorClock } from './indicatorClock.ts'
import type { Status } from '../motion/modules.ts'
type StatusBarAnimation = Status | 'confirm' | 'disco'
export type LampMode = 'running' | 'paused' | 'waiting' | 'completed' | 'failed' | 'busy'
import type { MeshStandardMaterial } from 'three'
function stripState(status?: LampMode) {
  if (status === 'running') return 'running'
  if (status === 'waiting' || status === 'paused') return 'paused'
  if (status === 'completed') return 'complete'
  if (status === 'failed') return 'softwareError'
  if (status === 'busy') return 'busy'
  return 'idle'
}

/** The opal diffuser and hub have separate materials and are not emitters on this circuit. */
export function createLampProjection(invalidate: () => void) {
  const brightness = indicatorClock(invalidate)
  const cabin = new Set<MeshStandardMaterial>()
  const strip = new Set<MeshStandardMaterial>()
  let rails = true, enabled = true
  let state: string = stripState()
  let activeRun: LampMode | undefined
  let transient:string | undefined
  let lastRequest = -1
  let timer: ReturnType<typeof setTimeout> | undefined
  function effect(next: string) {
    if (next === state) return
    state = next
    strip.forEach(paintStrip)
    if (enabled) invalidate()
  }
  function paintStrip(mat: MeshStandardMaterial) {
    // device.glb supplies the sRGB palette. Do not recolor the unlit plastic.
    const [swatch, wave] = mat.userData.flexVisualLamp?.states?.[state] ?? []
    if (state === 'off') mat.emissive.set(0)
    else if (swatch) mat.emissive.set(swatch)
    const emitting = enabled && state !== 'off'
    brightness(mat, emitting ? 1.65 : 0, emitting && wave === 'pulse')
  }
  let gain = 1
  function paintCabin(mat: MeshStandardMaterial) {
    mat.color.set(rails ? 0xffffff : 0xaaaeb0)
    mat.emissiveIntensity = rails ? 2.2 * gain : 0
  }
  function setEntranceLight(value: number) {
    if (gain === value) return
    gain = value
    cabin.forEach(paintCabin)
  }
  function bind(mat: MeshStandardMaterial) {
    if (mat.userData.flexLightChannel === 'cabin') {
      cabin.add(mat)
      mat.color.set(0xffffff)
      mat.emissive.set(0xf2ffff)
      paintCabin(mat)
    } else if (mat.userData.flexVisualLamp?.channel === 'status' && mat.userData.flexVisualLamp.kind === 'robot') {
      strip.add(mat)
      paintStrip(mat)
    } else {
      // Independent lenses keep their GLB palettes. Active instances receive
      // local emissive materials in the playback view.
      if (mat.userData.flexVisualLamp?.channel === 'status') return true
      // Preserve the independent hub and opal materials exactly as authored.
      return mat.userData.flexVisualLamp?.channel === 'hubPower' ||
        mat.userData.flexOpticalRole === 'opal diffusion cover, non-emitting'
    }
    return true
  }
  function setStatusLights(on: boolean) {
    if (enabled === on) return
    enabled = on
    strip.forEach(paintStrip)
    invalidate()
  }
  function sync(on: boolean, run?: LampMode, request: StatusBarAnimation = 'idle', revision = 0) {
    activeRun = run
    // A short visual acknowledgement, using only the palette exported in the GLB.
    // Rendering one more frame must never restart a transient.
    if (lastRequest !== revision) {
      lastRequest = revision
      clearTimeout(timer)
      transient=undefined
      timer = undefined
      if (request === 'confirm' || request === 'disco') {
        const frames = request === 'confirm' ? ['success','off','success'] : ['paused','success','recovery','paused']
        const advance = () => {
          const step = transient = frames.shift()
          timer = step ? setTimeout(advance, 230) : undefined
          if (activeRun === 'waiting' || activeRun === 'paused') return
          effect(step ?? stripState(activeRun))
        }
        advance()
      }
    }
    // Explicit animations in a recording are already sampled by its timeline.
    // A real pause or completion wins over any sampled acknowledgement.
    const next = run && run !== 'running' ? stripState(run)
      : request === 'updating' ? 'busy'
      : request === 'idle' || request === 'confirm' || request === 'disco'
        ? transient ?? stripState(run) : request
    if (rails === on && next === state) return
    const visible = rails !== on || enabled
    if (rails !== on) {
      rails = on
      cabin.forEach(paintCabin)
    }
    if (next !== state) {
      state = next
      strip.forEach(paintStrip)
    }
    if (visible) invalidate()
  }
  return { bind, sync, setEntranceLight, setStatusLights, brightness, get rails() { return rails } }
}
