import type { Profile } from '../graphics/settings'
import { t } from '../i18n'

export type Mode = 'show' | 'lab' | 'replay'
export type Session = {
  mode: Mode
  recording?: string
  file?: File
  exit: (destination?: 'home' | 'library') => void
}
type SessionFrame = HTMLIFrameElement & { flexSession?: Session }
export const session = (window.frameElement as SessionFrame | null)?.flexSession
const variant = import.meta.env.VITE_GRAPHICS_PROFILE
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
export function launch(mode: Mode, returned: (destination: 'home' | 'library') => void, recording?: string, file?: File) {
  if (document.getElementById('session')) return
  const frame: SessionFrame = document.createElement('iframe')
  frame.id = 'session'
  frame.title = modeTitle(mode)
  frame.allowFullscreen = true
  frame.flexSession = {
    mode, recording, file,
    exit(destination = 'home') {
      if (!frame.isConnected) return
      frame.flexSession = undefined
      frame.remove()
      returned(destination)
    },
  }
  frame.src = location.href
  document.body.append(frame)
  frame.focus()
}
