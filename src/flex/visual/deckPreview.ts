import * as T from 'three'

export const deckAspect=16/9

// The authored lens and pupil centers in device.glb determine the optical
// axis. FOV and roll are presentation choices, not measured camera intrinsics.
export function deckPreviewCamera(root: T.Object3D) {
  const lens = root.getObjectByName('R126_INTERIOR_LEFT_CAMERA')
  if (!lens) throw new Error('Missing virtual deck camera')
  root.updateWorldMatrix(true, true)
  function center(suffix: string) {
    const mesh = lens!.children.find(child => child.name.endsWith(suffix))
    if (!mesh) throw new Error('Missing camera lens surface')
    const bounds = new T.Box3().setFromObject(mesh)
    if (bounds.isEmpty()) throw new Error('Empty camera lens surface')
    return bounds.getCenter(new T.Vector3())
  }
  const position = center('_detail_mesh_3')
  const direction = position.clone().sub(center('_detail_mesh_2'))
  if (direction.lengthSq() < 1e-12) throw new Error('Undefined camera axis')
  const camera = new T.PerspectiveCamera(46, deckAspect, 0.009, 5)
  camera.position.copy(position)
  camera.up.set(0, 0, -1).transformDirection(root.matrixWorld)
  camera.lookAt(direction.normalize().add(position))
  camera.layers.enable(1)
  return camera
}

// A single offscreen frame per request. Do not reorient the operator camera,
// redraw the HUD, request media devices or start a background video loop.
export async function renderDeckPreview(renderer:T.WebGLRenderer, scene:T.Scene, root:T.Object3D) {
  const camera=deckPreviewCamera(root)
  const w=800, h=450
  const target=new T.WebGLRenderTarget(w,h,{colorSpace:T.SRGBColorSpace, samples:2})
  const previous=renderer.getRenderTarget()
  const pixels=new Uint8Array(w*h*4)
  try {
    renderer.setRenderTarget(target)
    renderer.clear()
    renderer.render(scene,camera)
    renderer.readRenderTargetPixels(target,0,0,w,h,pixels)
  } finally {
    renderer.setRenderTarget(previous)
    target.dispose()
  }
  const image=new ImageData(w,h)
  for(let y=0;y<h;y++) image.data.set(pixels.subarray(y*w*4,(y+1)*w*4),(h-1-y)*w*4)
  return createImageBitmap(image)
}
