/** CSS pixel insets. No DOM access on import or in the camera's read path. */
export type Insets = Readonly<{ top: number; right: number; bottom: number; left: number }>

let scene: Insets = { top: 62, bottom: 86, left: 0, right: 0 }
export const sceneInsets = () => scene

export function setSceneInsets(insets: Insets) {
  scene = insets
}

let probe: HTMLElement | undefined
let edges: Insets = { top: 0, bottom: 0, left: 0, right: 0 }

/** Read only when the viewport actually changes, never on a playback tick. */
export function safeArea() {
  if (!probe && typeof document !== 'undefined') {
    probe = document.createElement('div')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;inset:0;' +
      'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'
    document.body.appendChild(probe)
    const sync = () => {
      const css = getComputedStyle(probe!)
      edges = {
        top: parseFloat(css.paddingTop) || 0,
        right: parseFloat(css.paddingRight) || 0,
        bottom: parseFloat(css.paddingBottom) || 0,
        left: parseFloat(css.paddingLeft) || 0,
      }
    }
    sync()
    window.addEventListener('resize', sync)
    window.visualViewport?.addEventListener('resize', sync)
    document.addEventListener('fullscreenchange', sync)
  }
  return edges
}
