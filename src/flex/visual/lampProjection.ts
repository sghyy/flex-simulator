import type { StatusBarAnimation } from '../state/deviceState.ts'
import type { MeshStandardMaterial } from 'three'
import type { RunStatus } from '../runner/runSession.ts'

// Only the active foreground run owns the strip. The most recent, completed
// RunSession can remain accessible after leaving the summary. Keep paused
// output steady, without forcing animation frames for an otherwise idle view.
function stripState(status?: RunStatus) {
  if (status === 'running') return 'running'
  if (status === 'waiting' || status === 'paused') return 'paused'
  return 'idle'
}

/** The opal diffuser and hub have separate materials and are not emitters on this circuit. */
export function createLampProjection(invalidate: () => void) {
  const cabin = new Set<MeshStandardMaterial>()
  const strip = new Set<MeshStandardMaterial>()
  let rails = true, enabled = true
  let state: string = stripState()
  let activeRun: RunStatus | undefined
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
    const swatch = mat.userData.flexVisualLamp?.states?.[state]?.[0]
    if (swatch) mat.emissive.set(swatch)
    mat.emissiveIntensity = enabled && state !== 'off' ? 1.1 : 0
  }
  function paintCabin(mat: MeshStandardMaterial) {
    mat.emissiveIntensity = rails ? 1.7 : 0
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
      // The stacker lens is bound per installed instance, never to the robot strip.
      if (mat.userData.flexVisualLamp?.kind === 'stacker' && mat.userData.flexVisualLamp.channel === 'status') return true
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
  function sync(on: boolean, run?: RunStatus, request: StatusBarAnimation = 'idle', revision = 0) {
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
    const next = run === 'paused' || run === 'waiting' ? 'paused'
      : request === 'off' ? 'off' : request === 'updating' ? 'busy'
      : transient ?? stripState(run)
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
  return { bind, sync, setStatusLights }
}
