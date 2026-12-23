import { Vector3, type PerspectiveCamera } from 'three'

type Room = 'show' | 'lab'
const smooth = (x: number) => {
  const u = Math.max(0, Math.min(1, x))
  return u * u * (3 - 2 * u)
}

/** Display time only. All offsets settle at zero, including the short replay handoff. */
export function arrivalPose(room: Room, playback: boolean, body: boolean, ms: number) {
  const duration = playback ? 400 : room === 'show' ? 1380 : 1680
  const t = Math.min(1, Math.max(0, ms / duration))
  const push = room === 'show' ? (playback ? .028 : .135) * (1 - smooth(t)) : 0
  let rise = 0, glance = 0
  if (room === 'lab') {
    if (playback) rise = .028 * (1 - smooth(t))
    else {
      rise = .24 * (1 - smooth(t / .27))
        - .029 * smooth((t - .21) / .07) + .036 * smooth((t - .28) / .084)
        - .007 * smooth((t - .364) / .09)
      if (body) glance = smooth((t - .29) / .28) * (1 - smooth((t - .66) / .32))
    }
  }
  return { done: t >= 1, rise, push, glance }
}

// The baked walls and worktop share the same exposure as the live scene.
// Compensate the luminaires inside the cabinet as the room fades up.
export function entranceLight(ms: number) {
  const ambient = .085 + .915 * smooth((ms - 460) / 880)
  const cabin = smooth((ms - 190) / 155) / Math.max(.24, ambient)
  return { ambient, cabin }
}

/** The live camera is borrowed for drawing only. Never integrate the offset
 * into OrbitControls, operator movement, the director or a room bookmark. */
export function roomArrival(camera: PerspectiveCamera, invalidate: () => void,
  lighting: (ambient: number, cabin: number) => void) {
  const position = camera.position.clone(), rotation = camera.quaternion.clone(), direction = new Vector3()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let shot: { room: Room; playback: boolean; start: number; last?: number; elapsed: number; resolve(): void } | undefined
  let borrowed = false
  function restore() {
    if (!borrowed) return
    borrowed = false
    camera.position.copy(position)
    camera.quaternion.copy(rotation)
    camera.updateMatrixWorld()
  }
  function finish() {
    if (!shot) return
    restore()
    if (shot.room === 'show' && !shot.playback) lighting(1, 1)
    shot.resolve()
    shot = undefined
    invalidate()
  }
  function gate(e: Event) {
    if (!shot) return
    if (e instanceof KeyboardEvent && (e.ctrlKey || e.metaKey || e.altKey)) return
    e.stopImmediatePropagation()
    if (e.cancelable) e.preventDefault()
    if (e instanceof KeyboardEvent && e.key === 'Escape') finish()
  }
  for (const name of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'click', 'contextmenu'])
    window.addEventListener(name, gate, { capture: true, passive: false })
  window.addEventListener('blur', finish)
  window.addEventListener('resize', finish)
  document.addEventListener('visibilitychange', finish)
  reduced.addEventListener('change', finish)
  return {
    get active() { return !!shot },
    start(room: Room, playback: boolean) {
      finish()
      if (document.hidden || reduced.matches) return Promise.resolve()
      return new Promise<void>(resolve => {
        shot = { room, playback, start: performance.now(), elapsed: 0, resolve }
        invalidate()
      })
    },
    apply(t: number, target: Vector3, body: boolean) {
      if (!shot) return 0
      // Cold shader compilation can block the very first draw for longer
      // than the shot itself. Advance only on presented frames for normal
      // entry. During replay always hand back on wall time.
      const dt = shot.last === undefined ? 0 : Math.max(0, t - shot.last)
      shot.elapsed = shot.playback ? t - shot.start : shot.elapsed + Math.min(90, dt)
      shot.last = t
      const pose = arrivalPose(shot.room, shot.playback, body, shot.elapsed)
      if (pose.done) { finish(); return 0 }
      if (shot.room === 'show' && !shot.playback) {
        const { ambient, cabin } = entranceLight(shot.elapsed)
        lighting(ambient, cabin)
      }
      position.copy(camera.position)
      rotation.copy(camera.quaternion)
      borrowed = true
      if (pose.push) camera.position.addScaledVector(direction.subVectors(position, target), pose.push)
      camera.position.y += pose.rise
      if (pose.glance) {
        const pitch = Math.asin(camera.getWorldDirection(direction).y)
        camera.rotateX(-pose.glance * Math.max(0, Math.min(1.22, pitch + .95)))
      }
      camera.updateMatrixWorld()
      invalidate()
      return pose.glance
    },
    restore, finish,
  }
}
