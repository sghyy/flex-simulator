import * as T from 'three'
import { fadeGroup } from './installationKit.ts'

type Warm = (candidate: T.Group) => Promise<void>
type Item = { key: string; group: T.Group }

// The shader for a fading opaque finish is a separate WebGL program. Keep
// one representative per paint, using the very same clone hooks as the
// installation. Do not reparent, mark visible, or edit the GLB templates.
function candidateFor(items: Item[], fades: Set<T.Material>) {
  const candidate = new T.Group()
  const fading = new T.Group()
  const seen = new Set<T.Material>()
  for (const { key, group } of items) {
    // Instruments slide into view with their original opaque paint. Only
    // deck hardware, plates and the driver use transparent transitions.
    const canFade = /^(mod-(?!hub|hepa)|col[123]$|cover$|install-tools$)/.test(key)
    group.traverse((node) => {
      if (!(node instanceof T.Mesh)) return
      const mesh = new T.Mesh(node.geometry, node.material)
      mesh.receiveShadow = node.receiveShadow
      mesh.frustumCulled = false
      candidate.add(mesh)
      const paint = mesh.material
      if (!canFade || Array.isArray(paint) || paint.transparent || seen.has(paint)) return
      seen.add(paint)
      fading.add(mesh.clone())
    })
  }
  fadeGroup(fading, fades)(0.5)
  candidate.add(fading)
  return candidate
}

// Overlap just one pending batch with shader linking. Decoding the entire
// offline archive at once also holds every decompression buffer in memory.
export async function prewarmHardware(
  keys: string[],
  load: (key: string) => Promise<T.Group>,
  warm: Warm,
  progress: (done: number, total: number) => void,
  limited: boolean,
  fades: Set<T.Material>,
) {
  const start = performance.now()
  const unique = [...new Set(keys)]
  const total = unique.length
  const failed: string[] = []
  const size = limited ? 2 : 5
  const batch = (i: number) => Promise.allSettled(unique.slice(i, i + size).map(async (key) => load(key)))
  async function prepare(items: Item[]) {
    if (!items.length) return
    const staged = new Set<T.Material>()
    try {
      await warm(candidateFor(items, staged))
      for (const paint of staged) fades.add(paint)
    } catch (error) {
      for (const paint of staged) paint.dispose()
      // Isolate a faulty optional model. Preview and commit can retry that
      // single item later while the rest of this batch stays warm.
      if (items.length > 1) {
        for (const item of items) await prepare([item])
      } else {
        failed.push(items[0].key)
        console.warn('Hardware shader warmup skipped', items[0].key, error)
      }
    }
  }
  progress(0, total)
  let pending = batch(0)
  for (let i = 0; i < total; i += size) {
    const results = await pending
    pending = batch(i + size)
    const items: Item[] = []
    results.forEach((result, index) => {
      const key = unique[i + index]
      if (result.status === 'fulfilled') items.push({ key, group: result.value })
      else {
        failed.push(key)
        console.warn('Hardware prefetch skipped', key, result.reason)
      }
    })
    await prepare(items)
    progress(i + results.length, total)
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  return { loaded: total - failed.length, total, failed, elapsedMs: performance.now() - start }
}
