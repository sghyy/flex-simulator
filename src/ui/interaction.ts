import type { Menu } from './hudTypes.ts'

// A replay owns the equipment until restoration. Only an open player or
// library owns scene input. Browser pointer lock is a separate input state.
export function interaction(s: Menu) {
  const player = s.playback
  const replay = !!player?.active
  const installing = !!s.installation || s.wizard
  const pending = !!player?.loading || (replay && !player?.current)
  const activity = installing ? 'installation' : pending ? 'loading' : replay ? 'replay' : s.busy ? 'configuration' : 'idle'
  const observation = player?.catalog ? 'library' : player?.controlsVisible || s.director?.active ? 'director'
    : s.environment === 'show' ? 'orbit' : 'operator'
  const scene = !pending && (observation === 'operator' || observation === 'orbit')
  const input = scene && !s.switching
  return {
    activity, observation, scene,
    canSwitchRoom: !s.mode && input && (activity === 'idle' || activity === 'replay'),
    canConfigure: (!s.mode || s.mode === 'show') && input && observation === 'orbit' && !replay && !installing && !s.busy,
    canCapture: input && observation === 'operator' && !s.tray,
    canUseScreen: (!s.mode || s.mode === 'lab') && input && !s.tray && !s.selected && s.settingsPage !== 'compare',
    canAim: input && !s.cursor && !s.settingsPage && !s.tray,
  }
}

// Never publish the recording's temporary configuration as the user's save.
export function displayedAssembly(s: Menu) {
  return s.playback?.current?.movie.layout.assembly ?? s.state
}
