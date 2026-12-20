import * as T from 'three'
import { benchCamera } from '../world/camera'
import type { Menu } from './hudTypes'
import { createWalkPad, drawWalkPad, walkPadLayout } from './walkPad'

// Only this small sprite changes during thumb movement. The controls and
// the rest of the HUD keep their texture, even on high-DPR phones.
export function walkPadLayer(
  canvas: HTMLCanvasElement, layer: T.Scene, draw: () => void, protocolActive: () => boolean,
) {
  const pad = createWalkPad()
  const coarse = matchMedia('(pointer:coarse)')
  const surface = document.createElement('canvas')
  surface.width = surface.height = 256
  const ctx = surface.getContext('2d')!
  const texture = new T.CanvasTexture(surface)
  texture.colorSpace = T.SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = T.LinearFilter
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  sprite.position.z = -0.6
  sprite.renderOrder = 1
  sprite.frustumCulled = false
  sprite.visible = false
  layer.add(sprite)
  let menu: Menu | undefined
  let stick: ((dx: number, dy: number) => void) | undefined
  const visible = () =>
    coarse.matches &&
    menu?.environment === 'lab' &&
    menu.index < benchCamera &&
    !menu.stereo && !menu.captured && !menu.director?.active && !menu.playback?.controlsVisible && !menu.playback?.loading &&
    !menu.settingsPage &&
    !menu.tray &&
    !menu.installation &&
    !menu.wizard &&
    !menu.switching &&
    !menu.hidden &&
    (!menu.busy || protocolActive())
  const layout = () => (visible() ? walkPadLayout(canvas.clientWidth, canvas.clientHeight) : undefined)
  let width = 0,
    height = 0
  function repaint() {
    const geo = layout()
    sprite.visible = !!geo
    if (geo) {
      const { x, y, radius } = geo
      const diameter = radius * 2 + 32
      const dpr = surface.width / diameter
      ctx.resetTransform()
      ctx.clearRect(0, 0, surface.width, surface.height)
      ctx.setTransform(dpr, 0, 0, dpr, surface.width / 2 - x * dpr, surface.height / 2 - y * dpr)
      drawWalkPad(ctx, width, height, pad)
      texture.needsUpdate = true
      sprite.scale.set((2 * diameter) / width, (2 * diameter) / height, 1)
      sprite.position.set((2 * x) / width - 1, 1 - (2 * y) / height, -0.6)
    }
    draw()
  }
  function reset() {
    if (pad.state.id === undefined) return
    pad.reset()
    stick?.(0, 0)
    repaint()
  }
  function sync(next: Menu) {
    menu = next
    const sizeChanged = width !== canvas.clientWidth || height !== canvas.clientHeight
    width = canvas.clientWidth
    height = canvas.clientHeight
    const show = !!visible()
    if (sizeChanged || !show) reset()
    if ((sizeChanged && show) || show !== sprite.visible) repaint()
  }
  function bind(move: NonNullable<typeof stick>) {
    stick = move
    // A held thumb stays consumed even if another finger opened a panel
    // or switched modes and cancelled its movement before pointerup.
    const owned = new Set<number>()
    function route(e: PointerEvent) {
      const id = e.pointerId
      if (e.type === 'pointerdown') {
        if (e.pointerType !== 'touch' || !visible() || !pad.start(id, e.clientX, e.clientY, width, height))
          return
        owned.add(id)
        canvas.setPointerCapture(id)
      } else if (!owned.has(id)) return
      else if (e.type === 'pointermove') pad.move(id, e.clientX, e.clientY)
      else {
        owned.delete(id)
        pad.end(id)
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      move(pad.state.dx, pad.state.dy)
      repaint()
    }
    for (const event of [
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'lostpointercapture',
    ] as const)
      canvas.addEventListener(event, route, { capture: true, passive: false })
    window.addEventListener('blur', reset)
    document.addEventListener('visibilitychange', reset)
    document.addEventListener('fullscreenchange', reset)
    coarse.addEventListener('change', () => {
      if (menu) sync(menu)
    })
  }
  return { pad, layout, sync, bind, reset }
}
