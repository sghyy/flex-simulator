import { t } from '../i18n'
import type { Menu } from './hudTypes'
import { benchCamera } from '../world/camera'

// Pointer lock belongs to the browser. Only publish the captured state after
// its event; an embedded page or an immediate retry after Escape may refuse it.
export function mouseLook(
  canvas: HTMLCanvasElement,
  menu: Menu,
  update: () => void,
  notify: (message: string) => void,
) {
  let fullPending = false
  const fullscreen = () => document.fullscreenElement === document.documentElement
  let wasFull = fullscreen()
  let touch = false
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      touch = e.pointerType !== 'mouse'
    },
    true,
  )
  document.addEventListener('fullscreenchange', () => {
    if (wasFull && !fullscreen()) release()
    wasFull = fullscreen()
    update()
  })
  // Pointer lock and fullscreen need the same user gesture. Request the
  // pointer first, before the fullscreen request consumes activation.
  async function immersive(withMouse: boolean) {
    if (fullPending) return
    fullPending = true
    try {
      if (fullscreen()) {
        release()
        await document.exitFullscreen()
      } else {
        if (withMouse && !touch && !matchMedia('(pointer: coarse)').matches && allowed()) capture()
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      }
    } catch {
      release()
      notify(
        fullscreen()
          ? t('请用浏览器退出全屏', 'Use the browser to exit full screen')
          : t('浏览器未允许全屏，可继续在窗口中操作', 'Full screen unavailable. Continue in this window.'),
      )
    } finally {
      fullPending = false
    }
  }
  let requested = false
  let releasedAt = -Infinity
  const owns = () => document.pointerLockElement === canvas
  const allowed = () =>
    menu.environment === 'lab' && !menu.playback?.controlsVisible && !menu.switching && !menu.tray && menu.index < benchCamera
  let reading = false
  function focus(active: boolean) {
    reading = active && owns()
  }
  // The browser owns one lock for the entire session. Only input routing
  // changes between free look and the virtual fingertip on glass / menus.
  function sync() {
    if (menu.captured && !allowed()) release()
    if (!menu.captured || !allowed()) reading = false
    if (menu.captured && (reading || menu.wizard || menu.installation || menu.settingsPage)) {
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      const pt = menu.cursor ?? { x: w / 2, y: h / 2 }
      pt.x = Math.max(0, Math.min(w - 1, pt.x))
      pt.y = Math.max(0, Math.min(h - 1, pt.y))
      menu.cursor = pt
    } else menu.cursor = undefined
  }
  function release() {
    requested = false
    if (owns()) document.exitPointerLock()
  }
  function denied() {
    if (!requested) return
    requested = false
    notify(t('浏览器未接管鼠标，可按住拖动转头', 'Mouse capture unavailable. Drag to look around.'))
  }
  function capture() {
    if (owns() || requested) return release()
    if (!allowed()) return
    requested = true
    try {
      if (!canvas.requestPointerLock) return denied()
      canvas.focus({ preventScroll: true })
      canvas.requestPointerLock()?.catch(denied)
    } catch {
      denied()
    }
  }
  document.addEventListener('pointerlockchange', () => {
    if (owns() && (!requested || !allowed())) return release()
    requested = false
    if (menu.captured === owns()) return
    menu.captured = owns()
    reading = menu.captured && menu.index === 3
    if (!menu.captured) releasedAt = performance.now()
    canvas.style.cursor = menu.captured ? 'none' : 'default'
    update()
  })
  document.addEventListener('pointerlockerror', denied)
  window.addEventListener('blur', release)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) release()
  })
  return {
    capture,
    captureIfFree(){if(!requested)capture()},
    focus,
    sync,
    release,
    owns,
    allowed,
    immersive,
    justReleased: () => performance.now() - releasedAt < 160,
  }
}
export type MouseLook = ReturnType<typeof mouseLook>
