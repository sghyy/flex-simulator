import type { General } from '../settings'
import { stepMetres } from './gait.ts'

type Channels = Pick<General, 'ambientSounds' | 'actionSounds' | 'cueSound' | 'soundVolume'>
export type ActionSound =
  | 'drawerOpen'
  | 'drawerClose'
  | 'pick'
  | 'place'
  | 'tool'
  | 'connect'
  | 'disconnect'
  | 'windowOpen'
  | 'windowClose'
  | 'cloth'
  | 'tap'

// Partial first stride, then follow the same gait as the arms and camera.
// Dropped frames, looking around and changing the eye height must not fake steps.
export function footfalls() {
  const start = 0.22 / stepMetres(false)
  let next = start
  return (metres: number, fast = false) => {
    const length = stepMetres(fast)
    if (!(metres > 0 && metres <= length)) {
      next = start
      return false
    }
    next -= metres / length
    if (next > 1e-7) return false
    next += 1
    return true
  }
}

function synthesis(audio: AudioContext) {
  // Share a single noise recording across all filtered transients. Start each
  // contact at a different offset so repeated grabs never sound identical.
  const noise = audio.createBuffer(1, 4 * audio.sampleRate, audio.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const master = audio.createGain()
  master.gain.value = 0
  master.connect(audio.destination)
  function channel() {
    const gain = audio.createGain()
    gain.gain.value = 0
    gain.connect(master)
    return gain
  }
  const actions = channel(),
    room = channel(),
    cues = channel()
  let air: AudioBufferSourceNode | undefined
  function ventilation(active: boolean) {
    if (active === !!air) return
    if (air) {
      air.stop(audio.currentTime + 0.16)
      air = undefined
      return
    }
    const source = audio.createBufferSource()
    source.buffer = noise
    source.loop = true
    // The low register carries the fan rumble. A much quieter second
    // band supplies air from the ceiling diffuser without full-band hiss.
    const branches = [
      [165, 0.064],
      [940, 0.009],
    ].map(([hz, amplitude]) => {
      const band = audio.createBiquadFilter(),
        gain = audio.createGain()
      band.type = 'bandpass'
      band.frequency.value = hz
      band.Q.value = 0.85
      gain.gain.value = amplitude
      source.connect(band).connect(gain).connect(room)
      return { band, gain }
    })
    source.onended = () => {
      source.disconnect()
      for (const { band, gain } of branches) {
        band.disconnect()
        gain.disconnect()
      }
    }
    source.start()
    air = source
  }
  const levels = new Map<GainNode, number>()
  function mix(channel: GainNode, target: number) {
    if (levels.get(channel) === target) return
    levels.set(channel, target)
    channel.gain.setTargetAtTime(target, audio.currentTime, channel === room ? 0.03 : 0.006)
  }
  function configure(settings: Channels, active: boolean) {
    const volume = active ? settings.soundVolume / 100 : 0
    mix(master, volume)
    mix(actions, Number(settings.actionSounds))
    mix(cues, Number(settings.cueSound))
    mix(room, Number(settings.ambientSounds))
    ventilation(volume > 0 && settings.ambientSounds)
  }
  function voice(output: GainNode, intensity = 1, pitch = 1) {
    const now = audio.currentTime
    function envelope(delay: number, peak: number, attack: number, duration: number) {
      const start = now + delay,
        end = start + duration
      const gain = audio.createGain()
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(peak * intensity, start + attack)
      gain.gain.exponentialRampToValueAtTime(0.00001, end)
      gain.connect(output)
      return { start, end, gain }
    }
    function note(at: number, hz: number, to: number, peak: number, duration: number, attack = 0.003) {
      const { start, end, gain } = envelope(at, peak, attack, duration)
      const wave = audio.createOscillator()
      wave.frequency.setValueAtTime(hz * pitch, start)
      wave.frequency.exponentialRampToValueAtTime(to * pitch, end)
      wave.connect(gain)
      wave.onended = () => {
        wave.disconnect()
        gain.disconnect()
      }
      wave.start(start)
      wave.stop(end)
    }
    function brush(at: number, hz: number, peak: number, duration: number, attack: number) {
      const { start, end, gain } = envelope(at, peak, attack, duration)
      const source = audio.createBufferSource(),
        filter = audio.createBiquadFilter()
      source.buffer = noise
      filter.type = 'bandpass'
      filter.frequency.value = hz * pitch
      filter.Q.value = 0.92
      source.connect(filter).connect(gain)
      source.onended = () => {
        source.disconnect()
        filter.disconnect()
        gain.disconnect()
      }
      source.start(start, Math.random() * 3)
      source.stop(end)
    }
    return { note, brush }
  }
  function cue(warning: boolean) {
    voice(cues).note(0, warning ? 554 : 740, warning ? 440 : 880, 0.058, 0.2, 0.013)
  }
  function action(event: ActionSound | 'foot', amount: number) {
    const { note, brush } = voice(actions, amount, 0.96 + Math.random() * 0.08)
    // Short contacts use a dry leading edge followed by the resonance of the surface.
    function strike(at: number, hz: number, level: number) {
      brush(at, 1830, 0.17 * level, 0.043, 0.002)
      note(at, hz, hz * 0.78, 0.095 * level, 0.115)
      note(at + 0.002, hz * 2.41, hz * 2.39, 0.029 * level, 0.091)
    }
    switch (event) {
      case 'foot':
        note(0, 125, 53, 0.083, 0.205, 0.009)
        brush(0, 390, 0.26, 0.145, 0.008)
        brush(0.066, 870, 0.144, 0.172, 0.018)
        brush(0.11, 2180, 0.034, 0.29, 0.073)
        break
      case 'cloth':
        brush(0, 1670, 0.056, 0.32, 0.085)
        brush(0.096, 2540, 0.031, 0.21, 0.053)
        break
      case 'drawerOpen':
      case 'drawerClose':
        strike(0, 232, event === 'drawerOpen' ? 0.56 : 0.18)
        brush(0.018, 423, 0.2, 0.52, 0.16)
        brush(0.09, 1820, 0.05, 0.38, 0.18)
        strike(0.423, 152, event === 'drawerOpen' ? 0.25 : 0.77)
        break
      case 'windowOpen':
      case 'windowClose':
        brush(0, 439, 0.14, 0.78, 0.27)
        brush(0.052, 1380, 0.043, 0.57, 0.21)
        strike(event === 'windowOpen' ? 0 : 0.52, 207, 0.62)
        break
      case 'tool':
        brush(0, 970, 0.147, 0.238, 0.058)
        strike(0.104, 1190, 0.26)
        note(0.106, 2640, 2610, 0.012, 0.16)
        break
      case 'connect':
      case 'disconnect':
        brush(0, 1760, 0.116, 0.17, 0.027)
        strike(event === 'connect' ? 0.072 : 0, 841, 0.51)
        strike(event === 'connect' ? 0.085 : 0.047, 385, 0.42)
        break
      case 'pick':
        brush(0, 1870, 0.08, 0.19, 0.031)
        strike(0.025, 538, 0.23)
        break
      case 'place':
        strike(0, 260, 0.72)
        strike(0.039, 518, 0.22)
        break
      case 'tap':
        strike(0, 484, 0.34)
    }
  }
  return { configure, cue, action }
}

export function interactionSounds(initial: Channels) {
  let prefs = initial,
    lab = false,
    count = 0
  let audio: AudioContext | undefined, synth: ReturnType<typeof synthesis> | undefined
  const step = footfalls()
  const audible = () => lab && !document.hidden && prefs.soundVolume > 0
  function refresh() {
    if (lab && audio && !synth) {
      try {
        synth = synthesis(audio)
      } catch {
        // A WebView can expose AudioContext without all the synthesis nodes.
        return
      }
    }
    synth?.configure(prefs, audible())
    if (!audible() || !prefs.actionSounds) step(0)
  }
  function unlock(event: Event) {
    // The gesture that enters the lab happens in the showroom. Unlock there,
    // but wait until the lab is visible to allocate and start its soundscape.
    if (!event.isTrusted || !window.AudioContext || audio?.state === 'running') return
    try {
      audio ??= new window.AudioContext()
      refresh()
      if (audio.state !== 'running') void audio.resume().catch(() => {})
    } catch {
      // Browsers may disallow Web Audio. Keep visual feedback and never queue a delayed cue.
    }
  }
  for (const name of ['pointerdown', 'keydown', 'touchend'])
    document.addEventListener(name, unlock, { capture: true, passive: true })
  document.addEventListener('visibilitychange', refresh)
  return {
    get count() {
      return count
    },
    sync(settings: Channels, active: boolean) {
      prefs = settings
      lab = active
      refresh()
    },
    cue(warning: boolean) {
      if (!audible() || !prefs.cueSound || !synth || audio?.state !== 'running') return
      synth.cue(warning)
      count++
    },
    play(name: ActionSound, amount = 1) {
      if (!audible() || !prefs.actionSounds || !(amount > 0) || audio?.state !== 'running') return
      synth?.action(name, Math.min(1, amount))
    },
    walk(metres: number, fast = false) {
      if (!audible() || !prefs.actionSounds || audio?.state !== 'running') return
      if (step(metres, fast)) synth?.action('foot', fast ? 1 : 0.76)
    },
  }
}
