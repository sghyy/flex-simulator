import { Mesh, MeshStandardMaterial, type Object3D } from 'three'
import type { Engine } from '../engine/engine.ts'
import type { Device } from '../runtime/devices.ts'

type Lens = {
  group: Object3D
  node: Mesh
  source: MeshStandardMaterial
  pulse: MeshStandardMaterial
}

// mod-tower.glb identifies the emitting lens explicitly. Do not guess an
// equivalent mesh on a different module or paint an entire shared material.
function bind(group: Object3D): Lens | undefined {
  const node = group.getObjectByName('STATUS_LIGHT_MESH')
  if (!(node instanceof Mesh) || !(node.material instanceof MeshStandardMaterial)) return
  const source = node.material
  const meta = source.userData.flexVisualLamp
  if (meta?.kind !== 'stacker' || meta.channel !== 'status') return
  const pulse = source.clone()
  node.material = pulse
  return { group, node, source, pulse }
}

const swatch = { red: 'error', green: 'running', blue: 'attention', white: 'idle' } as const

export function createModuleIdentification(machine: { installed: ReadonlyMap<string, Object3D> }) {
  const active = new Map<Device, Lens>()
  return function sample(engine: Engine, reducedMotion: boolean) {
    for (const [device, lens] of active) {
      if (engine.identification(device) && machine.installed.get(device.id) === lens.group) continue
      if (lens.node.material === lens.pulse) lens.node.material = lens.source
      lens.pulse.dispose()
      active.delete(device)
    }
    if (!engine.identifyingTower) return
    for (const device of engine.devices.all) {
      if (device.part !== 'stacker') continue
      const request = engine.identification(device)
      const group = machine.installed.get(device.id)
      if (!request || !group) continue
      let lens = active.get(device)
      if (!lens) {
        lens = bind(group)
        if (!lens) continue
        active.set(device, lens)
      }
      const { color, startedAt } = request
      const states = lens.source.userData.flexVisualLamp.states
      // The GLB has no yellow swatch. Use the driver's named sRGB color.
      const rgb = color === 'yellow' ? color : states?.[swatch[color]]?.[0] ?? color
      lens.pulse.emissive.set(rgb)
      // Hardware specifies half power and a pulse. Its waveform and period
      // are a visual approximation on the same clock as the moving meshes.
      const phase = ((engine.now - startedAt) / 1500) * Math.PI * 2
      lens.pulse.emissiveIntensity = reducedMotion ? 0.5 : 0.25 * (1 + Math.cos(phase))
    }
  }
}
