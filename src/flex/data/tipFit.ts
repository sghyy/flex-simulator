import data from '../../../data/visual/tip-fit.json' with { type: 'json' }
import type { Device } from '../runtime/devices.ts'

type Fit = Readonly<{ visualTipOverlapMm: number; ejectorRestHeightMm: number; adapter?: string }>
const registrations: Record<string, Fit> = data.pipettes
const tips: Record<string, { lengthMm: number }> = data.tips

export function tipFit(tool: Device) {
  const key = tool.definition?.id
  if (!key || !Object.hasOwn(registrations, key)) throw new Error('Unregistered pipette mesh')
  return Object.freeze(registrations[key])
}

export function tipLengthMm(part: string) {
  if (!Object.hasOwn(tips, part)) throw new Error('Unregistered tip mesh')
  return tips[part].lengthMm
}

// The mouth is the local origin of every tip GLB. In the mounted frame it
// sits above the nozzle endpoint. This is a mesh registration only.
export function tipMouthMm(tool: Device, nozzle: string) {
  const [x, y, z] = tool.anchors[nozzle]
  return Object.freeze([x, y, z + tipFit(tool).visualTipOverlapMm] as const)
}
export function ejectorRiseMm(tool: Device, overlap = tipFit(tool).visualTipOverlapMm) {
  return Math.max(0, overlap - tipFit(tool).ejectorRestHeightMm)
}
