import * as T from 'three'
import type { MotionStep } from '../runtime/install.ts'

export type MotionKit = {
  preview: T.Group
  tile: T.Group
  shared?: readonly string[]
  sharedFiles?: readonly string[]
  rearTile?: T.Group
  cover?: T.Group
  module: T.Group
  tool: T.Group
  slot: string
  paints: Set<T.Material>
  geometry: Set<T.BufferGeometry>
}

export const stage: Record<MotionStep, number> = {
  loosen: 0,
  lift: 1,
  align: 2,
  connect: 3,
  seat: 4,
  tighten: 5,
}
const smooth = T.MathUtils.smoothstep
const engagedY = -0.00345

export function node(group: T.Object3D, name: string) {
  const part = group.getObjectByName(name)
  if (!part) throw new Error('Missing installation geometry: ' + name)
  return part
}

// Hands carry solid objects. Keep the automatic reveal available when
// manual playback is off, without editing shared GLB materials or textures.
const reveals = new WeakMap<T.Object3D, () => void>()
export function solidPreview(node: T.Object3D) {
  for (let parent: T.Object3D | null = node; parent; parent = parent.parent) {
    const reveal = reveals.get(parent)
    if (reveal) {
      reveal()
      break
    }
  }
  node.visible = true
}

// A fade uses its own materials and keeps borrowed textures/geometry intact.
// The stationary endpoints use the exact original materials, including finish shaders.
export function fadeGroup(group: T.Object3D, owned: Set<T.Material>) {
  const paints = new Map<T.Material, T.Material>()
  const meshes: { mesh: T.Mesh; original: T.Material; fade: T.Material }[] = []
  group.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return
    const original = mesh.material as T.Material
    let fade = paints.get(original)
    if (!fade) {
      fade = original.clone()
      fade.transparent = true
      fade.onBeforeCompile = original.onBeforeCompile
      fade.customProgramCacheKey = original.customProgramCacheKey
      paints.set(original, fade)
      owned.add(fade)
    }
    meshes.push({ mesh, original, fade })
  })
  const apply = (alpha: number) => {
    group.visible = alpha > 0
    if (!group.visible) return
    for (const [original, fade] of paints) fade.opacity = original.opacity * alpha
    for (const entry of meshes) entry.mesh.material = alpha === 1 ? entry.original : entry.fade
  }
  reveals.set(group, () => apply(1))
  return apply
}

// Loosen a screw, carry it clear of the opening, withdraw and travel over
// the next screw. Tightening follows the same path in reverse. Turn counts,
// lift heights and cable bends are visual timings, not machine telemetry.
export function fasteners(plate: T.Group, preview: T.Group, tool: T.Group, paints: Set<T.Material>) {
  const screws = ['LEFT', 'RIGHT'].map((id) => {
    const screw = node(plate, 'DECK_INSTALL_SCREW_' + id)
    preview.attach(screw)
    return { screw, fade: fadeGroup(screw, paints) }
  })
  const fade = fadeGroup(tool, paints)
  const clearance = 0.064
  const turn = Math.PI * 4
  function position(t: number) {
    const slide = smooth(t, 0.405, 0.595)
    const x = T.MathUtils.lerp(screws[0].screw.position.x, screws[1].screw.position.x, slide)
    tool.position.set(x, clearance, screws[0].screw.position.z)
    tool.rotation.y = turn
    fade(smooth(t, 0.005, 0.07) * (1 - smooth(t, 0.955, 1)))
    for (let i = 0; i < 2; i++) {
      const { screw, fade } = screws[i]
      const local = t - 0.59 * i
      const spin = smooth(local, 0.115, 0.295)
      const withdraw = smooth(local, 0.298, 0.405)
      screw.position.y = spin * 0.005 + withdraw * 0.049
      screw.rotation.y = turn * spin
      fade(1 - smooth(withdraw, 0.5, 1))
      if (local >= 0 && local <= 0.41) {
        tool.position.y =
          T.MathUtils.lerp(clearance, engagedY, smooth(local, 0, 0.108)) +
          screw.position.y +
          (clearance - engagedY - 0.054) * smooth(withdraw, 0.8, 1)
        tool.rotation.y = screw.rotation.y
      }
    }
  }
  return position
}
