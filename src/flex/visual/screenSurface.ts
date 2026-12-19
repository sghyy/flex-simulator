import * as T from 'three'
import { screenMapper } from '../../world/screenReach.ts'
import type { Screen } from '../display/screen.ts'

/** A replaceable LCD surface. No page, permission or hardware state lives here. */
export function createScreenSurface(screen: Pick<Screen, 'canvas' | 'onPaint'>, invalidate: () => void) {
  const { width, height } = screen.canvas
  const texture = new T.CanvasTexture(screen.canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.flipY = false
  texture.anisotropy = 4
  const detach = screen.onPaint(() => {
    texture.needsUpdate = true
    invalidate()
  })
  const material = new T.MeshBasicMaterial({
    map: texture,
    toneMapped: false,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.ZeroFactor,
    blendSrcAlpha: T.ZeroFactor,
    blendDstAlpha: T.ZeroFactor,
  })
  let locate: ReturnType<typeof screenMapper> | undefined
  function point(x: number, y: number) {
    if (!locate) throw new Error('主机显示面缺失，请检查模型版本。')
    return locate(x, y)
  }
  return {
    attach(mesh: T.Mesh) {
      mesh.material = material
      mesh.userData.screen = true
      locate ??= screenMapper(mesh)
    },
    point,
    hit(uv: T.Vector2) {
      const p = texture.transformUv(uv.clone())
      return { screen: true as const, x: p.x * width, y: p.y * height }
    },
    // Only called after the normal raycast missed the visible glass.
    behindCasing(ray: T.Ray) {
      const a = point(0, 0)
      const across = point(width, 0).sub(a), down = point(0, height).sub(a)
      const plane = new T.Plane().setFromNormalAndCoplanarPoint(across.clone().cross(down).normalize(), a)
      const p = ray.intersectPlane(plane, new T.Vector3())
      if (!p) return false
      p.sub(a)
      const u = p.dot(across) / across.lengthSq(), v = p.dot(down) / down.lengthSq()
      return u >= 0 && u <= 1 && v >= 0 && v <= 1
    },
    dispose() {
      detach()
      material.dispose()
      texture.dispose()
    },
  }
}
