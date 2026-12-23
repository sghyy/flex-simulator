import type { Profile } from '../graphics/settings'
import type { GraphicsMode as Mode } from '../graphics/modes.ts'
import { locale, t, type Locale } from '../i18n'

export type { Mode }
export type Look = {style:'original'|'white'|'studio'|'flat';opaque:boolean;tier?:import('../graphics/settings').Tier}
export type Session = {
  language: Locale
  summary?: {title:string; steps?:number; durationMs?:number}
  present():void
  mode: Mode
  look?: {value:Look; personal:boolean}
  recording?: string
  file?: File
  exit: (destination?: 'home' | 'library') => void
}
type SessionFrame = HTMLIFrameElement & { flexSession?: Session }
export const session = (window.frameElement as SessionFrame | null)?.flexSession
const variant = import.meta.env.MODE === 'desktop' ? 'desktop' : import.meta.env.VITE_GRAPHICS_PROFILE
export const profile: Profile =
  variant === 'managed' || variant === 'desktop' || variant === 'web' || variant === 'developer'
    ? variant : import.meta.env.DEV || import.meta.env.MODE === 'review' ? 'developer' : 'web'

export const modeTitle = (mode: Mode) => ({
  show: t('展厅', 'Showroom'),
  lab: t('实验室', 'Laboratory'),
  replay: t('协议回放', 'Protocol Replay'),
})[mode]

// A document owns exactly one scene, including its event listeners, audio,
// timers and WebGL context. The launcher never holds a reference to the engine.
export function launch(mode: Mode, returned: (destination: 'home' | 'library') => void, recording?: string, file?: File, summary?:Session['summary'], fullscreen=false, look?:Session['look']) {
  if (document.getElementById('session')) return
  const frame: SessionFrame = document.createElement('iframe')
  frame.id = 'session'
  frame.title = modeTitle(mode)
  frame.allowFullscreen = true
  const card = document.querySelector('[data-mode="'+mode+'"]')?.getBoundingClientRect()
  frame.style.opacity = '0'
  let waiting: MutationObserver | undefined
  frame.flexSession = {
    mode, recording, file, summary, look, language:locale(),
    present() {
      waiting?.disconnect()
      if (!frame.style.opacity) return
      frame.style.removeProperty('opacity')
      if (!card || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const start = [card.top,innerWidth-card.right,innerHeight-card.bottom,card.left].map(n=>n+'px').join(' ')
      frame.animate([{clipPath:'inset('+start+' round 18px)'},{clipPath:'inset(0px round 0px)'}],
        {duration:380,easing:'cubic-bezier(.2,.8,.25,1)'})
    },
    exit(destination = 'home') {
      if (!frame.isConnected) return
      waiting?.disconnect()
      document.removeEventListener('fullscreenchange',syncFullscreen)
      frame.flexSession = undefined
      frame.remove()
      returned(destination)
    },
  }
  // Let the bootstrap error/retry UI through even if the entry module fails.
  frame.onload = () => {
    if (!frame.style.opacity) return
    const retry = frame.contentDocument?.getElementById('retry')
    if (!retry) return frame.flexSession?.exit()
    if (!retry.hidden) return frame.flexSession?.present()
    waiting = new MutationObserver(() => frame.flexSession?.present())
    waiting.observe(retry,{attributes:true,attributeFilter:['hidden']})
  }
  frame.src = location.href
  function syncFullscreen() {
    const child=frame.contentWindow
    if (frame.isConnected && child) frame.contentDocument?.dispatchEvent(new Event('fullscreenchange'))
  }
  document.addEventListener('fullscreenchange',syncFullscreen)
  document.body.append(frame)
  // Fullscreen is optional. Consume the click here, before any asynchronous
  // engine loading. Removing this iframe automatically leaves fullscreen.
  if (fullscreen && document.fullscreenEnabled && !document.fullscreenElement) {
    try { void frame.requestFullscreen({navigationUI:'hide'}).catch(()=>{}) }
    catch { /* Restricted embedded browsers still open the scene. */ }
  }
  frame.focus()
}
