import { Mesh, MeshStandardMaterial, type Object3D } from 'three'
import type { LampMode } from '../visual/lampProjection.ts'
import type { LampBrightness } from '../visual/indicatorClock.ts'
import { temperatureDigits } from '../visual/temperatureDigits.ts'
import type { ModulePose } from './modules.ts'
import { thermalLamp, type ThermalReading } from './thermalDisplay.ts'

const identifyColors: Record<string, string> = {
  blue: '#357bff', red: '#ff3021', green: '#23f153', yellow: '#ffd34f', white: '#f1f5f5',
}

// A shared GLB can occur at multiple slots. Only replace the lamp material
// for this occurrence, and restore the exact source on exit or reverse seek.
export function moduleIndicators(group: Object3D, brightness: LampBrightness) {
  const lcd = temperatureDigits(group)
  const lenses: Mesh[] = []
  group.traverse(node => {
    if (node instanceof Mesh && node.material instanceof MeshStandardMaterial &&
        node.material.userData.flexVisualLamp?.channel === 'status') lenses.push(node)
  })
  const lights = lenses.map(node => {
    const source = node.material as MeshStandardMaterial
    const { kind, states } = source.userData.flexVisualLamp
    let paint: MeshStandardMaterial | undefined
    let last = ''
    function detach() {
      if (!paint) return
      brightness(paint, 0)
      if (node.material === paint) node.material = source
    }
    return {
      apply(identify: ModulePose['identify'], reading: ThermalReading, run: LampMode | undefined, waiting: boolean) {
        let state = 'idle'
        if (kind === 'stacker') {
          if (waiting) state = 'attention'
          else if (run === 'running' || run === 'waiting' || run === 'paused') state = 'running'
          else if (run === 'busy') state = 'busy'
        } else if (kind === 'temperature' || kind === 'heater' || kind === 'cycler') {
          state = thermalLamp(kind, reading)
        }
        const next = identify ? 'identify-' + identify.color : state
        if (last === next) return
        last = next
        if (!identify && state === 'idle') return detach()
        const [color, wave] = states[state] ?? states.idle
        paint ??= source.clone()
        node.material = paint
        paint.emissive.set(identify ? identifyColors[identify.color] ?? identifyColors.blue : color)
        brightness(paint, 1.5, !!identify || wave === 'pulse')
      },
      dispose() {
        detach()
        paint?.dispose()
      },
    }
  })
  return {
    apply(pose: ModulePose, reading: ThermalReading, run: LampMode | undefined, waiting: boolean) {
      lcd?.apply(reading.digits)
      for (const light of lights) light.apply(pose.identify, reading, run, waiting)
    },
    dispose() {
      for (const light of lights) light.dispose()
      lcd?.dispose()
    },
  }
}
