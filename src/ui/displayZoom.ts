import type { Screen } from '../flex/display/screen.ts'
import { t } from '../i18n.ts'
import type { OperatorGuide } from '../world/installationCamera.ts'
import type { Handwork } from '../world/handwork.ts'
import type { Menu } from './hudTypes.ts'
import { interaction } from './interaction.ts'
import { safeArea, sceneInsets } from './safeFrame.ts'
import { zoomGlass } from './zoomGlass.ts'

type ZoomOptions = {
  screen: Screen
  canvas: HTMLCanvasElement
  menu: Menu
  guide: Pick<OperatorGuide, 'reach'>
  view: { readonly transitioning: boolean }
  work: Pick<Handwork, 'allowGlass' | 'busy' | 'carrying'>
  clearInputs(): void
  transitioning(): boolean
  visible(x: number, y: number): boolean
  update(): void
}

const style = `
#lcd-expand, #lcd-zoom button {
  display:flex; align-items:center; justify-content:center; gap:7px; height:44px;
  color:#f2faf9; border:1px solid #ffffff38; background:#102235f2; border-radius:13px;
  padding:0 13px; font:600 14px/1.2 system-ui,sans-serif; cursor:pointer;
  touch-action:manipulation; white-space:nowrap; -webkit-tap-highlight-color:transparent
}
#lcd-expand { position:fixed; width:108px; z-index:2; box-shadow:0 3px 15px #02142033 }
#lcd-expand[hidden],#lcd-zoom button[hidden] { display:none }
#lcd-expand svg { flex:none; color:#73e6d0 }
#lcd-zoom {
  position:fixed; margin:0; box-sizing:border-box; width:100%; height:100%; height:100dvh; max-width:none; max-height:none;
  padding:max(6px,env(safe-area-inset-top)) max(6px,env(safe-area-inset-right))
          max(6px,env(safe-area-inset-bottom)) max(6px,env(safe-area-inset-left));
  overflow:hidden; border:0; background:#061426eb; color:#f2faf9;
  touch-action:none; user-select:none; -webkit-user-select:none; overscroll-behavior:none;
}
#lcd-zoom[open] { display:grid; grid-template-rows:44px minmax(0,1fr); gap:6px }
#lcd-zoom::backdrop { background:#0715254d }
#lcd-zoom header { display:flex; align-items:center; gap:10px; padding-left:5px }
#lcd-zoom strong { font:600 14px/1.2 system-ui,sans-serif; margin-right:auto }
#lcd-zoom button:last-of-type { background:#73e6d0; color:#102235 }
#lcd-zoom section { position:relative; display:grid; place-items:center; overflow:hidden; border-radius:9px; touch-action:none }
@media (orientation:portrait) {
  #lcd-zoom section::after {
    content:attr(aria-label); position:absolute; bottom:8%; text-align:center; pointer-events:none;
    color:#c7dcdf; font:500 13px/1.4 system-ui,sans-serif
  }
  #lcd-zoom header:has(button:first-of-type:not([hidden])) + section::after { display:none }
}
#lcd-zoom canvas {
  width:auto; height:auto; max-width:100%; max-height:100%; min-width:0; min-height:0;
  display:block; aspect-ratio:1024/600; pointer-events:none; border-radius:5px
}
`

/** Mount the physical panel's original 2D canvas as a native modal. Its WebGL
 * texture continues to use that same canvas. No route, camera or clock copy. */
export function createDisplayZoom(options: ZoomOptions) {
  const { screen, canvas, menu, guide, view, work, clearInputs, transitioning, visible, update } = options
  const coarse = matchMedia('(any-pointer: coarse)')
  const sheet = document.createElement('style')
  sheet.textContent = style
  const expand = document.createElement('button')
  expand.id = 'lcd-expand'
  expand.hidden = true
  expand.type = 'button'
  expand.setAttribute('aria-haspopup', 'dialog')
  expand.setAttribute('aria-controls', 'lcd-zoom')
  expand.innerHTML = `<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
    <path d="M2 7V3H6M14 3H18V7M18 13V17H14M6 17H2V13M7 10H13M10 7V13"/>
    </svg><span></span>`
  const label = expand.querySelector('span')!
  const panel = document.createElement('dialog')
  panel.id = 'lcd-zoom'
  panel.setAttribute('aria-labelledby','lcd-caption')
  const header = document.createElement('header')
  const caption = document.createElement('strong')
  caption.id = 'lcd-caption'
  const fit = document.createElement('button')
  fit.hidden = true
  const exit = document.createElement('button')
  exit.autofocus = true
  const viewport = document.createElement('section')
  header.append(caption, fit, exit)
  panel.append(header, viewport)
  document.head.append(sheet)
  document.body.append(expand, panel)
  let room: Menu['environment'] | undefined
  const allowed = () => {
    if (transitioning() || menu.captured || menu.settingsPage || menu.selected || menu.tray ||
        menu.playback?.catalog || menu.playback?.controlsVisible || menu.director?.active) return false
    if (menu.installation && (!('instrument' in menu.installation) || menu.installation.phase !== 'waiting')) return false
    return menu.environment !== 'lab' || (!work.busy && !work.carrying)
  }
  const enabled = () => panel.open && room === menu.environment &&
    allowed() && interaction(menu).canUseScreen && !document.hidden
  const glass = zoomGlass(viewport, screen, enabled, fit, update)
  function reset() {
    if (panel.open) glass.reset()
  }
  function close() {
    if (!panel.open) return
    glass.reset()
    room = undefined
    panel.close()
    screen.canvas.remove()
    clearInputs()
    canvas.focus({ preventScroll: true })
    update()
  }
  let lastVisible: { x: number; y: number; checked: number } | undefined
  function locate(confirm = false) {
    if (!coarse.matches || menu.hidden || view.transitioning ||
        !allowed() || !interaction(menu).canUseScreen) return
    const { readable, bounds } = guide.reach()
    if (!readable) return
    const x = (bounds.left + bounds.right) / 2
    const y = (bounds.top + bounds.bottom) / 2
    // A stationary replay can redraw the HUD every frame. Reuse a recent
    // positive hit only for the button. A real tap always tests the scene.
    const now = performance.now()
    if (confirm || !lastVisible || lastVisible.x !== x || lastVisible.y !== y || now - lastVisible.checked > 100) {
      lastVisible = undefined
      if (!visible(x, y)) return
      lastVisible = { x, y, checked: now }
    }
    const frame = sceneInsets()
    const right = canvas.clientWidth - frame.right
    const side = right - bounds.right >= 124 ? bounds.right + 8 :
      bounds.left - frame.left >= 124 ? bounds.left - 116 : undefined
    const left = side ?? Math.max(frame.left + 4, Math.min(right - 112, x - 54))
    const below = bounds.bottom + 8
    const above = bounds.top - 52
    const top = side !== undefined ? y - 22 :
      below + 44 <= canvas.clientHeight - frame.bottom ? below :
      above >= frame.top ? above : Math.min(canvas.clientHeight - safeArea().bottom - 48, below)
    return { left: Math.round(left), top: Math.round(top) }
  }
  function sync() {
    if (panel.open) {
      if (!allowed() || room !== menu.environment) close()
      return
    }
    const position = locate()
    expand.hidden = !position
    if (!position) return
    const text = t('放大屏幕','Enlarge')
    if (label.textContent !== text) label.textContent = text
    expand.style.left = position.left + 'px'
    expand.style.top = position.top + 'px'
  }
  expand.addEventListener('click', () => {
    if (panel.open || !locate(true)) return
    if (menu.environment === 'lab' && !work.allowGlass()) return
    clearInputs()
    room = menu.environment
    caption.textContent = t('机载屏幕','Touchscreen')
    viewport.setAttribute('aria-label', t('单指操作，双指缩放或平移', 'Tap with one finger. Pinch or pan with two.'))
    fit.textContent = t('适应屏幕','Fit')
    exit.textContent = t('关闭','Close')
    expand.hidden = true
    viewport.append(screen.canvas)
    panel.showModal()
    update()
  })
  function keys(e: KeyboardEvent) {
    if (!panel.open) return
    e.stopImmediatePropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    }
  }
  const cancel = () => glass.cancel()
  window.addEventListener('keydown', keys, true)
  window.addEventListener('resize', reset)
  window.addEventListener('blur', cancel)
  window.visualViewport?.addEventListener('resize', reset)
  document.addEventListener('visibilitychange', cancel)
  panel.addEventListener('cancel', e => { e.preventDefault(); close() })
  exit.addEventListener('click', close)
  return {
    get open() { return panel.open },
    sync, close,
    dispose() {
      close()
      window.removeEventListener('keydown', keys, true)
      window.removeEventListener('resize', reset)
      window.removeEventListener('blur', cancel)
      window.visualViewport?.removeEventListener('resize', reset)
      document.removeEventListener('visibilitychange', cancel)
      panel.remove()
      expand.remove()
      sheet.remove()
    },
  }
}
