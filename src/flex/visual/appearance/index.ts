import * as T from 'three'
import type { AppearanceId } from '../../../appearance/catalog'
import { aaw } from '../../../appearance/aaw'
import { binding, type Pipette } from './bindings'
import { isRegion, paintedSurface } from './surface'
import { applyPowder } from './powder'
import { markings, plate } from './marks'

type Paint = Exclude<ReturnType<typeof binding>, undefined | 'seal'>

// One controller per scene. Borrow the GLB pool, own only derived resources.
// Applying again after an assembly commit picks up newly mounted clones.
export function createAppearance(root: T.Object3D, world: T.Object3D) {
  const materials = new Map<string, T.MeshStandardMaterial>()
  const regions = new Map<T.BufferGeometry, T.BufferGeometry>()
  const labels = new Map<Pipette, T.Texture>()
  const restore: (() => void)[] = []
  let prints: ReturnType<typeof markings> | undefined

  function finish(base: T.MeshStandardMaterial, name: Paint, asset: string) {
    const key = base.uuid + ':' + name + (name === 'plate' ? asset : '')
    const cached = materials.get(key)
    if (cached) return cached
    const m = base.clone()
    // Material.copy doesn't copy the simulator's baked-light and powder hooks.
    m.onBeforeCompile = base.onBeforeCompile.bind(base)
    m.customProgramCacheKey = base.customProgramCacheKey.bind(base)
    m.roughness = aaw.roughness
    m.metalness = aaw.metalness
    m.vertexColors = isRegion(name)
    m.color.set(m.vertexColors || name === 'plate' ? '#ffffff' : aaw.colors[name])
    if (name === 'plate') {
      const id = asset as Pipette
      if (!labels.has(id)) labels.set(id, plate(id))
      m.map = labels.get(id)!
    } else if (name === 'emblem') {
      m.customProgramCacheKey = () => base.customProgramCacheKey() + ':pale-ink'
      m.onBeforeCompile = (shader, renderer) => {
        base.onBeforeCompile(shader, renderer)
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb=mix(vec3(.93,.94,.96),vec3(.72,.76,.83),smoothstep(.2,.7,diffuseColor.g));',
        )
      }
    } else if (name !== 'ink') m.map = null
    if (name === 'frame' || name === 'shell' || name === 'fascia' || name === 'gantry')
      applyPowder(m, aaw.powder, m.vertexColors)
    else if (name === 'housing' || name === 'gripper')
      applyPowder(m, asset === 'device' ? aaw.powder : aaw.housing, false)
    materials.set(key, m)
    return m
  }
  function clear() {
    prints?.detach()
    for (const undo of restore) undo()
    restore.length = 0
  }
  function visit(node: T.Object3D, owner: string) {
    const asset = node.userData.assetKey ?? owner
    if (node instanceof T.Mesh && node.material instanceof T.MeshStandardMaterial) {
      const { material, geometry, visible } = node
      const name = binding(asset, node.parent?.name ?? '', node.name, material.name)
      if (name) {
        restore.push(() => {
          node.material = material
          node.geometry = geometry
          node.visible = visible
        })
        if (name === 'seal') node.visible = !aaw.hidden.includes(name) && visible
        else {
          if (isRegion(name)) {
            if (!regions.has(geometry))
              regions.set(geometry, paintedSurface(geometry, name, aaw.colors, aaw.hidden))
            node.geometry = regions.get(geometry)!
          }
          node.material = finish(material, name, asset)
        }
      }
    }
    for (const child of node.children) visit(child, asset)
  }
  function apply(id: AppearanceId) {
    clear()
    if (id !== 'aaw') return
    try {
      visit(root, '')
      prints ??= markings()
      const host = root.getObjectByName('device')
      if (!host) throw Error('Missing instrument body')
      prints.attach(host)
      // Bench rebuilds own and dispose their dedicated guide materials.
      const cables = world.getObjectByName('Bench cable assemblies')
      for (const role of ['guide', 'liner'] as const) {
        const part = cables?.getObjectByName('Cable assembly · ' + role)
        if (part instanceof T.Mesh) {
          const color: T.Color = part.material.color,
            original = color.clone()
          restore.push(() => color.copy(original))
          color.set(aaw.colors[role])
        }
      }
    } catch (error) {
      clear()
      throw error
    }
  }
  return {
    apply,
    dispose() {
      clear()
      prints?.dispose()
      for (const resource of [...regions.values(), ...materials.values(), ...labels.values()])
        resource.dispose()
      regions.clear()
      materials.clear()
      labels.clear()
    },
  }
}
