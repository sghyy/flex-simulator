import { BufferAttribute, Mesh, type BufferGeometry, type Matrix4, type Object3D } from 'three'
import { unzlibSync } from 'three/addons/libs/fflate.module.js'

export type MouldAtlas = {
  version: 1
  sources: Record<string, string>
  assets: Record<string, { parts: Record<string, number>; data: string }>
}

/** A compact local lookup key, including instance placement for repeated GLB meshes.
 * The baking tool verifies source files separately with a full content digest. */
export function mouldKey(g: BufferGeometry, world: Matrix4): string {
  const { position, normal } = g.attributes
  let h = 2166136261
  const add = (x: number) => {
    h = Math.imul(h ^ Math.round(x * 1e6), 16777619)
  }
  for (const value of world.elements) add(value)
  for (let t = 0; t < 19; t++) {
    const i = Math.floor(((position.count - 1) * t) / 18)
    for (const attr of [position, normal]) {
      add(attr.getX(i))
      add(attr.getY(i))
      add(attr.getZ(i))
    }
  }
  return (h >>> 0).toString(36)
}

/** Call before batching, at the original GLB root. Missing/stale atlases
 * leave the entire mould untouched, so sibling attributes remain compatible. */
export function attachMouldLight(root: Object3D, id: string, atlas: MouldAtlas): number {
  const asset = atlas.assets[id]
  if (atlas.version !== 1 || !asset) return 0
  const meshes: Mesh[] = []
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    if (o instanceof Mesh) meshes.push(o)
  })
  const bytes = unzlibSync(Uint8Array.from(atob(asset.data), (c) => c.charCodeAt(0)))
  const offsets = meshes.map((m) => asset.parts[mouldKey(m.geometry, m.matrixWorld)])
  if (
    offsets.some(
      (at, i) =>
        !Number.isInteger(at) ||
        at < 0 ||
        at + meshes[i].geometry.attributes.position.count > bytes.length - 768,
    )
  )
    return 0
  const used = new Set<BufferGeometry>()
  meshes.forEach((m, i) => {
    // The 96 black lid has a shared ring primitive with many placements.
    if (used.has(m.geometry)) m.geometry = m.geometry.clone()
    used.add(m.geometry)
    const n = m.geometry.attributes.position.count
    const rgb = new Uint8Array(3 * n)
    for (let j = 0; j < n; j++) {
      const src = 3 * bytes[768 + offsets[i] + j]
      rgb[j * 3] = bytes[src]
      rgb[j * 3 + 1] = bytes[src + 1]
      rgb[j * 3 + 2] = bytes[src + 2]
    }
    m.geometry.setAttribute('light8', new BufferAttribute(rgb, 3, true))
  })
  return meshes.length
}
