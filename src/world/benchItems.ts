import * as T from 'three'
import type { buildMachine } from '../flex/visual/machine'
import { benchOrigin } from './worktop'

type Row = Readonly<{ id: string; part: string; x: number; z: number }>

// The worktop receives baked light. Add only the local contact falloff here so
// it follows the object and disappears completely when the object is removed.
function contactPatch() {
  const canvas = document.createElement('canvas')
  canvas.width = 156
  canvas.height = 114
  const ctx = canvas.getContext('2d')!
  ctx.filter = 'blur(4px)'
  ctx.beginPath()
  ctx.roundRect(14, 14, 128, 86, 6)
  ctx.fill()
  const material = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(canvas),
    opacity: 0.56,
    transparent: true,
    depthWrite: false,
  })
  const patch = new T.Mesh(new T.PlaneGeometry(0.156, 0.114).rotateX(-Math.PI / 2), material)
  patch.position.y = 0.0008
  patch.layers.set(1)
  return patch
}

// Geometry, finishes and atlases are shared with the device. Only instancing
// buffers belong to an individual rack, including those used to draw icons.
function release(group: T.Group) {
  group.traverse((node) => {
    if (node instanceof T.InstancedMesh) node.dispose()
  })
}

export function makeBenchItems(
  machine: Pick<ReturnType<typeof buildMachine>, 'piece'>,
  renderer: T.WebGLRenderer,
) {
  const root = new T.Group()
  root.name = 'Workbench items'
  root.position.copy(benchOrigin)
  const bounds = new Map<string, T.Box3>()
  const icons = new Map<string, Promise<HTMLCanvasElement>>()
  let patch: T.Mesh | undefined
  let current = new Map<string, T.Group>()
  let request = 0

  async function model(part: string) {
    const group = await machine.piece(part)
    let box = bounds.get(part)
    if (!box) {
      box = new T.Box3().setFromObject(group, true)
      bounds.set(part, box)
    }
    // Loose pieces rest on their lowest point. Their model origins and the
    // assembly's parent-relative mounting offsets are left intact.
    const centre = box.getCenter(new T.Vector3())
    group.position.set(-centre.x, -box.min.y, -centre.z)
    return group
  }

  async function prepare(rows: readonly Row[]) {
    const ticket = ++request
    const next = new Map<string, T.Group>()
    const entries = await Promise.all(
      rows.map(async ({ id, part, x, z }) => {
        let item = current.get(id)
        if (!item || item.userData.part !== part) {
          const piece = await model(part)
          item = new T.Group()
          item.name = part
          item.userData = { benchId: id, part }
          // Loose bodies are visible in the polished table. Keep the many
          // instanced inserts out of its lower-resolution reflection pass.
          piece.traverse((node) => {
            if (node instanceof T.Mesh && !(node instanceof T.InstancedMesh)) node.layers.set(0)
          })
          const shadow = (patch ??= contactPatch()).clone()
          shadow.raycast = () => {}
          item.add(piece, shadow)
        }
        next.set(id, item)
        return { x, z, item }
      }),
    )
    if (next.size !== rows.length) throw new Error('Duplicate workbench instance')
    return () => {
      if (ticket !== request) return
      request++
      for (const [id, item] of current) {
        if (next.get(id) === item) continue
        root.remove(item)
        release(item)
      }
      for (const { x, z, item } of entries) {
        item.position.set(x * 0.001, 0, z * 0.001)
        if (item.parent !== root) root.add(item)
      }
      current = next
      root.updateMatrixWorld(true)
    }
  }

  function thumbnail(part: string) {
    let icon = icons.get(part)
    if (!icon) {
      icon = model(part)
        .then((piece) => photograph(renderer, piece, bounds.get(part)!))
        .catch((error) => {
          icons.delete(part)
          throw error
        })
      icons.set(part, icon)
    }
    return icon
  }
  return { root, prepare, thumbnail }
}

// Use the application's WebGL context and a neutral, fixed light rig. This
// scene never contains a second machine and does not depend on the active room.
export async function photograph(
  renderer: T.WebGLRenderer,
  piece: T.Group,
  box: T.Box3,
  eye = new T.Vector3(0.174, 0.226, 0.32),
) {
  const scene = new T.Scene()
  const key = new T.DirectionalLight(0xfff7eb, 1.95)
  key.position.set(-2, 4, 2)
  const rim = new T.DirectionalLight(0xdcf2ff, 1.25)
  rim.position.set(2, 2, -3)
  scene.add(piece, key, rim, new T.HemisphereLight(0xf6fbff, 0xb6c3c9, 1.34))
  const { y } = box.getSize(new T.Vector3())
  const camera = new T.OrthographicCamera(-4 / 3, 4 / 3, 1, -1, 0.01, Math.max(1, eye.length() * 2))
  camera.layers.enable(1)
  camera.position.copy(eye)
  camera.position.y += y / 2
  camera.lookAt(0, y / 2, 0)
  camera.updateMatrixWorld()
  const size = box.clone().applyMatrix4(camera.matrixWorldInverse).getSize(new T.Vector3())
  camera.zoom = 1.84 / Math.max(size.y, size.x * 0.75)
  camera.updateProjectionMatrix()

  const width = 256,
    height = 192
  const target = new T.WebGLRenderTarget(width, height, {
    samples: Math.min(4, renderer.capabilities.maxSamples),
  })
  const pixels = new Uint8Array(width * height * 4)
  const previous = renderer.getRenderTarget()
  const color = renderer.getClearColor(new T.Color())
  const alpha = renderer.getClearAlpha()
  const shadows = renderer.shadowMap.needsUpdate
  try {
    try {
      renderer.setRenderTarget(target)
      renderer.setClearColor(0, 0)
      renderer.clear()
      renderer.render(scene, camera)
    } finally {
      renderer.setRenderTarget(previous)
      renderer.setClearColor(color, alpha)
      renderer.shadowMap.needsUpdate = shadows
    }
    await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height, pixels)
  } finally {
    release(piece)
    target.dispose()
  }
  // WebGL readback is bottom-up, linear and premultiplied. The HUD consumes
  // straight-alpha sRGB canvases, including antialiased silhouette pixels.
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(width, height)
  const c = new T.Color()
  for (let i = 0; i < width * height; ++i) {
    const p = 4 * i
    const a = pixels[p + 3]
    if (!a) continue
    const q = 4 * ((height - 1 - Math.floor(i / width)) * width + (i % width))
    c.setRGB(pixels[p] / a, pixels[p + 1] / a, pixels[p + 2] / a).convertLinearToSRGB()
    image.data[q] = 255 * c.r
    image.data[q + 1] = 255 * c.g
    image.data[q + 2] = 255 * c.b
    image.data[q + 3] = a
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}
