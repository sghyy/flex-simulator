import { phonePose } from '../world/phonePose.ts'

// Follow Photo Sphere Viewer's split between motion and stereo activation.
// https://photo-sphere-viewer.js.org/plugins/stereo.html
// Keep the existing scene, renderer, input policy and replay clock.
type Mode = 'off' | 'requesting' | 'unavailable' | 'mono' | 'dual'
type Failure = 'insecure' | 'missing' | 'denied' | 'no-data'
type OrientationSource = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<PermissionState>
}

export function createPhoneVR(redraw: () => void, refreshHud: () => void) {
  let mode: Mode = 'off'
  let failure: Failure | undefined
  let pose = phonePose()
  let session = 0
  let wake: WakeLockSentinel | undefined
  let ownedFullscreen = false
  let timeout = 0, timer = 0, countdown = 0
  let displayTicket = 0
  let last: DeviceOrientationEvent | undefined

  function applyOrientation(e: DeviceOrientationEvent) {
    const {alpha, beta, gamma} = e
    if (alpha == null || beta == null || gamma == null ||
        !Number.isFinite(alpha) || !Number.isFinite(beta) || !Number.isFinite(gamma)) return
    const angle = window.screen.orientation?.angle ?? window.orientation ?? 0
    pose.push(alpha, beta, gamma, angle)
    last = e
    if (mode === 'requesting') {
      clearTimeout(timeout)
      mode = 'mono'
      refreshHud()
    }
    redraw()
  }

  function onResize() {
    // A screen rotation may be reported before the updated viewport dimensions.
    if (mode === 'dual' && innerWidth < innerHeight) mono()
  }

  function onRotation() {
    if (last) applyOrientation(last)
    if (mode === 'dual' && innerWidth < innerHeight) mono()
    else refreshHud()
  }

  function releaseDisplay() {
    ++displayTicket
    const active = wake
    wake = undefined
    if (active) void active.release().catch(() => {})
    if (ownedFullscreen && document.fullscreenElement === document.documentElement)
      void document.exitFullscreen().catch(() => {})
    ownedFullscreen = false
  }

  async function keepAwake(token: number) {
    if (!navigator.wakeLock || document.hidden) return
    try {
      const handle = await navigator.wakeLock.request('screen')
      if (token !== displayTicket || document.hidden) await handle.release()
      else wake = handle
    } catch { /* Battery saver and browser policy may disable wake lock. */ }
  }

  function visibility() {
    if (mode !== 'dual') return
    if (document.hidden) {
      // Never recalibrate using the orientation of a phone in the background.
      clearInterval(timer)
      countdown = 0
    } else {
      if (!wake || wake.released) void keepAwake(displayTicket)
      refreshHud()
    }
  }

  function mono() {
    if (mode !== 'dual') return
    mode = 'mono'
    clearInterval(timer)
    countdown = 0
    releaseDisplay()
    refreshHud()
  }

  function fullChanged() {
    if (ownedFullscreen && !document.fullscreenElement) mono()
  }

  function detach() {
    clearTimeout(timeout)
    clearInterval(timer)
    countdown = 0
    window.removeEventListener('deviceorientation', applyOrientation)
    window.removeEventListener('orientationchange', onRotation)
    window.removeEventListener('resize', onResize)
    screen.orientation?.removeEventListener?.('change', onRotation)
    document.removeEventListener('visibilitychange', visibility)
    document.removeEventListener('fullscreenchange', fullChanged)
    window.removeEventListener('pagehide', mono)
    releaseDisplay()
    last = undefined
  }

  function stop() {
    if (mode === 'off') return
    ++session
    mode = 'off'
    detach()
  }

  function fail(reason: Failure) {
    mode = 'unavailable'
    failure = reason
    detach()
    refreshHud()
  }

  // Invoked directly by the tap. iOS must see a user gesture before any await.
  async function start() {
    stop()
    const id = ++session
    mode = 'requesting'
    failure = undefined
    pose = phonePose()
    if (!window.isSecureContext) return fail('insecure')
    const sensor = window.DeviceOrientationEvent as OrientationSource | undefined
    if (!sensor) return fail('missing')
    try {
      const grant = await sensor.requestPermission?.()
      if (id !== session) return
      if (grant && grant !== 'granted') return fail('denied')
      window.addEventListener('deviceorientation', applyOrientation)
      window.addEventListener('orientationchange', onRotation)
      window.addEventListener('resize', onResize)
      screen.orientation?.addEventListener?.('change', onRotation)
      document.addEventListener('visibilitychange', visibility)
      document.addEventListener('fullscreenchange', fullChanged)
      window.addEventListener('pagehide', mono)
      timeout = window.setTimeout(() => {
        if (id === session && mode === 'requesting') fail('no-data')
      }, 4000)
    } catch {
      if (id === session) fail('denied')
    }
  }

  function dual() {
    if (mode !== 'mono' || innerWidth < innerHeight) return
    mode = 'dual'
    const token = ++displayTicket
    if (!document.fullscreenElement && document.fullscreenEnabled) {
      void document.documentElement.requestFullscreen().then(() => {
        if (token === displayTicket) ownedFullscreen = true
        else if (mode !== 'dual' && document.fullscreenElement === document.documentElement)
          void document.exitFullscreen().catch(() => {})
      }).catch(() => { /* Keep tracking in a normal tab. */ })
    }
    void keepAwake(token)
    countdown = 5
    timer = window.setInterval(() => {
      if (--countdown === 0) {
        clearInterval(timer)
        pose.recenter()
      }
      refreshHud()
    }, 1000)
    refreshHud()
  }

  return {
    get mode() { return mode },
    get failure() { return failure },
    get orientation() { return pose.orientation },
    get countdown() { return countdown },
    start, stop, mono, dual,
    recenter() {
      if (mode === 'mono') {
        pose.recenter()
        redraw()
      }
    },
  }
}

export type PhoneVR = ReturnType<typeof createPhoneVR>
