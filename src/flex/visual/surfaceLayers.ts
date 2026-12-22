import { Color, Mesh, type Group, type Material, type Object3D } from 'three'

const highlight = 1, inspection = 2, handoff = 4, concealed = 8
const focusColor = new Color(0x50e4fa)
type Surface = {
  flags: number
  base: Mesh['material']
  applied: Mesh['material']
  cast: boolean
  order: number
  beforeMask?: boolean
}

/**
 * Temporary effects on one Flex. The four scopes can be changed independently.
 * Tint applies to the shell, inspection caps shell opacity, a handoff fades the
 * entire branch and a diagnostic wireframe suppresses the original solids.
 * Only this layer owns the transient material clones. It never owns a GLB,
 * texture, instance matrix, light or the visibility of the placement group.
 */
export function createSurfaceLayers(instances: ReadonlySet<Object3D> = new Set()) {
  const live = new Map<Mesh, Surface>()
  const scopes = new Map<number, Set<Mesh>>()
  const copies = new Map<Material, Map<number, Material>>()
  let inspected: readonly Group[] = []
  let selected: Group | undefined
  let fade = 1
  let released = false

  // Cache by the effect combination, never by the animated opacity. Two
  // meshes using the same source must not tint or fade each other.
  function variant(source: Material, flags: number) {
    if (!flags) return source
    let combinations = copies.get(source)
    if (!combinations) copies.set(source, combinations = new Map())
    let mat = combinations.get(flags)
    if (!mat) {
      mat = source.clone()
      // Three.js Material.copy omits the callbacks used by Flex PBR finishes.
      mat.onBeforeCompile = source.onBeforeCompile
      mat.customProgramCacheKey = source.customProgramCacheKey
      if (flags & highlight) {
        if ('color' in mat && mat.color instanceof Color) mat.color.lerp(focusColor, .46)
        if ('emissive' in mat && mat.emissive instanceof Color) mat.emissive.lerp(focusColor, .28)
      }
      if (flags & (inspection | handoff)) {
        // A transmissive shell is sorted into the refraction pass even with
        // transparent=true. The temporary see-through layer uses alpha only.
        if ('transmission' in mat) mat.transmission = 0
        mat.transparent = true
        mat.depthWrite = false
      }
      combinations.set(flags, mat)
    }
    const opacity = flags & inspection ? Math.min(.20, source.opacity * .42) : source.opacity
    mat.opacity = flags & handoff ? opacity * fade : opacity
    return mat
  }

  function original(mesh: Mesh) {
    const state = live.get(mesh)
    return state && state.applied === mesh.material ? state.base : mesh.material
  }

  function write(mesh: Mesh, flags: number) {
    let state = live.get(mesh)
    if (!state) {
      state = {flags:0, base:mesh.material, applied:mesh.material, cast:mesh.castShadow, order:mesh.renderOrder}
      live.set(mesh, state)
    }
    // A newer material supplied by the model (for example a new paint
    // variant) supersedes the old base instead of being undone at teardown.
    if (mesh.material !== state.applied) state.base = mesh.material
    if (flags & concealed) {
      state.beforeMask ??= mesh.visible
      mesh.visible = false
    } else if (state.beforeMask !== undefined) {
      mesh.visible = state.beforeMask
      state.beforeMask = undefined
    }
    state.flags = flags
    const style = flags & ~concealed
    const base = state.base
    mesh.material = !style ? base : Array.isArray(base)
      ? base.map(m => variant(m, style)) : variant(base, style)
    state.applied = mesh.material
    mesh.castShadow = flags & (inspection | handoff) ? false : state.cast
    mesh.renderOrder = flags & inspection ? 1 : state.order
    if (!flags) live.delete(mesh)
  }

  function scope(effect: number, next?: Set<Mesh>) {
    if (released) return
    const old = scopes.get(effect)
    if (old) for (const mesh of old)
      if (!next?.has(mesh)) write(mesh, live.get(mesh)!.flags & ~effect)
    if (next) {
      for (const mesh of next) write(mesh, (live.get(mesh)?.flags ?? 0) | effect)
      scopes.set(effect, next)
    } else scopes.delete(effect)
  }

  // A lid, attached object or mounted tip set remains its own visual owner.
  // Warning colors, emissive lamps and liquid tints have independent meanings.
  function shells(groups: readonly Group[]) {
    const meshes = new Set<Mesh>()
    function add(node: Object3D) {
      if (node instanceof Mesh && !node.userData.replayLiquid && !node.userData.screen &&
          node.name !== 'STATUS_LIGHT_MESH' &&
          (!node.name.startsWith('replay-tip-') || node.name === 'replay-tip-normal')) {
        const mat = original(node)
        if (!(Array.isArray(mat) ? mat.some(m => m.userData.flexVisualLamp) : mat.userData.flexVisualLamp))
          meshes.add(node)
      }
      for (const child of node.children) {
        if (child.userData.instance || instances.has(child) || child.name === 'replay-tips') continue
        add(child)
      }
    }
    groups.forEach(add)
    return meshes
  }

  return {
    original,
    highlight(group?: Group) {
      if (released || group === selected) return
      selected = group
      scope(highlight, group && shells([group]))
    },
    inspect(groups: readonly Group[]) {
      if (released || (groups.length === inspected.length && groups.every((g,i) => inspected[i] === g))) return
      inspected = [...groups]
      scope(inspection, groups.length ? shells(groups) : undefined)
    },
    fade(group?: Group, opacity = 1) {
      if (released) return
      fade = opacity
      if (!group || opacity === 1) return scope(handoff)
      const meshes = new Set<Mesh>()
      // A temporarily masked mesh must still inherit the current fade
      // when the diagnostic is cleared before the handoff ends.
      group.traverse(node => { if (node instanceof Mesh) meshes.add(node) })
      scope(handoff, meshes)
    },
    conceal(meshes?: readonly Mesh[]) {
      scope(concealed, meshes && new Set(meshes))
    },
    dispose() {
      for (const mesh of live.keys()) write(mesh, 0)
      scopes.clear()
      for (const variants of copies.values()) for (const m of variants.values()) m.dispose()
      copies.clear()
      selected = undefined
      inspected = []
      released = true
    },
  }
}

export type SurfaceLayers = ReturnType<typeof createSurfaceLayers>
