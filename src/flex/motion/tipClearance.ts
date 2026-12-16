import envelope from '../../../data/visual/tip-clearance.json' with { type: 'json' }
import { tipMouthMm, ejectorRiseMm } from '../data/tipFit.ts'
import { parentOf } from '../runtime/assembly.ts'
import type { Device, Devices } from '../runtime/devices.ts'
import type { TipMatch } from '../runtime/spatial.ts'
import { home, type RigPose } from './gantry.ts'
import { obstacles, intersectsSweep, shift, type Box } from './obstacles.ts'

const mesh: Record<string, Box[]> = envelope
type Pickup = {
  tool: Device
  slot: string
  matches: readonly TipMatch[]
  target: RigPose
  preview?: 'hover' | 'mouth'
}

// Each straight segment is reversible, including the parent switch. Sweep
// both the empty and loaded silhouettes in one pass. Include a second
// mounted instrument with its own tips even while it stays retracted.
export function checkTipPath(devices: Devices, above: RigPose, pickup?: Pickup, start: RigPose = home) {
  const scene = obstacles(devices)
  let vertical = -Infinity
  for (const mount of ['left', 'right']) {
    const tool = devices.at(mount)
    if (tool?.definition?.kind !== 'pipette') continue
    const active = pickup?.tool === tool ? pickup : undefined
    const matches = active?.matches ?? devices.spatial.heldTips(tool)
    const origin = devices.spatial.worldMm(tool, start)
    const approach = devices.spatial.worldMm(tool, above)
    const bottom = active && devices.spatial.worldMm(tool, active.target)
    const rise = matches.length ? ejectorRiseMm(tool) : 0
    const ejector = mesh['ejector' + tool.definition.channels].map((b) => {
      const raised = shift(b, [0, 0, rise])
      if (active) raised[2] = b[2]
      return raised
    })
    const bodies = [...mesh[tool.part], ...ejector]
    const tips = matches.flatMap(({ tip, nozzle }) => {
      const mouth = tipMouthMm(tool, nozzle)
      return mesh['tip-' + tip.origin.parent.device.part].map((b) => shift(b, mouth))
    })
    for (const { box, slot } of scene) {
      // Exclude only the intentional rack/adapter contact, only on descent.
      const seat = active && !active.preview && (slot === active.slot || slot === parentOf(active.slot))
      for (const [part, boxes] of [
        ['instrument', bodies],
        ['tips', tips],
      ] as const) {
        // A verified opening replaces just the solid target box for the
        // displayed tips. Keep the carrier, tool and lateral checks intact.
        const aperture = active?.preview === 'mouth' && slot === active.slot && part === 'tips'
        for (const b of boxes) {
          if (b[2] + (bottom?.[2] ?? approach[2]) >= box[5]) continue
          const horizontal = intersectsSweep(b, origin, approach, box)
          if (horizontal || (!seat && !aperture && bottom && intersectsSweep(b, approach, bottom, box))) {
            // Surface previews deliberately stop above the first visible
            // obstruction. Never shorten a pickup or bypass a lateral clash.
            if (!horizontal && active?.preview) {
              vertical = Math.max(vertical, box[5] - b[2] - approach[2])
              continue
            }
            const name = 'TipPathObstructed'
            throw Object.assign(new Error(name), {
              name,
              slot,
              mount,
              part,
              phase: horizontal ? 'horizontal' : 'vertical',
            })
          }
        }
      }
    }
  }
  return vertical
}
