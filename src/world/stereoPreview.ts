import { PerspectiveCamera, StereoCamera, Vector2, Vector3, Vector4 } from 'three'
import type { Quaternion, Scene, WebGLRenderer } from 'three'
import { cardboardLens } from './cardboard.ts'
import type { depthPass } from './depth.ts'

// The table is at y=0. A fixed eye point 1.57 m above the operator floor
// keeps the deck and display together, independent of the user's saved pose.
export const stereoPosition = new Vector3(0.26, 0.517, 1.02)

export function fixedStereoRig() {
  const centre = new PerspectiveCamera(54, 1, 0.04, 18)
  const target = new Vector3(0.26, 0.245, -0.18)
  centre.position.copy(stereoPosition)
  centre.lookAt(target)
  centre.focus = centre.position.distanceTo(target)
  centre.updateMatrixWorld()
  const pair = new StereoCamera()
  pair.eyeSep = 0.064
  const eyes = [pair.cameraL, pair.cameraR] as const

  function project(aspect: number, mask: number) {
    // Fit the machine in narrower eye windows without moving the observer.
    centre.aspect = aspect
    centre.zoom = Math.min(1, aspect / 1.065)
    centre.updateProjectionMatrix()
    pair.update(centre)
    for (const eye of eyes) {
      // Three defaults to different eye layers. Flex uses layer 1 on both
      // sides for the screen, machine details and bench accessories.
      eye.layers.mask = mask
      eye.near = centre.near
      eye.far = centre.far
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert()
      eye.updateMatrixWorld()
    }
    return eyes
  }
  return { project, focus: centre.focus }
}

// The viewer lenses set the frusta. Converging them on a point on the machine
// as in the flat-screen preview would move the whole room when turning.
export function cardboardRig() {
  const eyes = [new PerspectiveCamera(), new PerspectiveCamera()] as const
  const lenses = [cardboardLens(-1), cardboardLens(1)] as const
  let previousAspect = 0
  function project(aspect: number, mask: number, head: Quaternion) {
    for (let i = 0; i < eyes.length; i++) {
      const eye = eyes[i], lens = lenses[i]
      if (aspect !== previousAspect) lens.configure(eye, aspect)
      eye.layers.mask = mask
      eye.quaternion.copy(head)
      eye.position.copy(stereoPosition)
      eye.translateX(lens.offset)
      eye.updateMatrixWorld()
    }
    previousAspect = aspect
    return eyes
  }
  return { project, lenses }
}

// Fit two equally sized physical viewports, even with a fractional DPR.
// Centre short windows in portrait so turning a phone never stretches the view.
export function eyeWindow(width: number, height: number) {
  const w = Math.floor(width / 2)
  const h = Math.min(height, Math.floor(w / 0.77))
  return { w, h, bottom: Math.floor((height - h) / 2) }
}

export function stereoPreview(renderer: WebGLRenderer, pass: ReturnType<typeof depthPass>) {
  const rig = fixedStereoRig()
  const mobile = cardboardRig()
  const viewport = new Vector4(), scissor = new Vector4(), size = new Vector2()
  return (scene: Scene, mask: number, head?: Quaternion) => {
    renderer.getDrawingBufferSize(size)
    const { w, h, bottom } = eyeWindow(size.x, size.y)
    if (!w || !h) return
    const eyes = head ? mobile.project(w / h, mask, head) : rig.project(w / h, mask)
    const dpr = renderer.getPixelRatio()
    const clipping = renderer.getScissorTest()
    renderer.getViewport(viewport)
    renderer.getScissor(scissor)
    const previous = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(null)
      renderer.setScissorTest(false)
      renderer.clear()
      renderer.setScissorTest(true)
      for (let i = 0; i < 2; i++) {
        const x = i === 0 ? 0 : size.x - w
        renderer.setViewport(x / dpr, bottom / dpr, w / dpr, h / dpr)
        renderer.setScissor(x / dpr, bottom / dpr, w / dpr, h / dpr)
        // Reuse one half-size HDR target. Both eyes observe one device frame.
        pass.render(scene, eyes[i], true, rig.focus, w, h, head ? mobile.lenses[i] : undefined)
      }
    } finally {
      renderer.setViewport(viewport)
      renderer.setScissor(scissor)
      renderer.setScissorTest(clipping)
      renderer.setRenderTarget(previous)
    }
  }
}
