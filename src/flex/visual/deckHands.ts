import { MathUtils, Vector3, type Object3D } from 'three'
import type { InstallPart, InstallPose } from '../runtime/install.ts'
import { driverFrame, grip, marker, type HandFrame } from './manualAction.ts'

const smooth = MathUtils.smoothstep
const mm = (x: number, y: number, z: number) => new Vector3(x, y, z).multiplyScalar(0.001)

// Carrier moves and cable bends already have authoritative trajectories.
// Sample the moving children after those transforms, in the exported frame.
// A side approach or a right-column half turn therefore needs no special IK.
export function deckHands(
  module: Object3D,
  tile: Object3D,
  tool: Object3D | undefined,
  part: InstallPart,
  shared: readonly string[],
  plugs: Object3D[],
  plates: Object3D[],
) {
  const base = module.children[0] ?? module
  const tower = module.getObjectByName('mod-tower')
  const lid = module.getObjectByName('mod-readerLid')
  const extras = [
    'mod-chute',
    'mod-chuteCover',
    'mod-magnetic',
    'mod-collar',
    'mod-collarTall',
    'mod-spacerShort',
    'mod-spacerTall',
    'LIFT_OUT_BIN_BODY',
  ]
    .filter((name) => !shared.includes(name))
    .map((name) => module.getObjectByName(name))
    .filter((o): o is Object3D => !!o)
  // Contact centres measured on the *fitted* caddies and side lips, in the
  // unrotated GLB frame. A right-side installation turns both bars together.
  const fitted: Record<string, [number, number, number, number]> = {
    temperature: [21.75, 15, -43, 111.75],
    shaker: [37.5, 15, -43, 101],
    cycler: [23.5, 12, -137, 117.5],
    reader: [143, 9, -43, 149],
    vacuum: [140, 17, -43, 151],
    trash: [0, 18, 0, 116],
    magnetic: [64, 29, -43, 0],
  }
  const key = part.startsWith('vacuum') ? 'vacuum' : part.startsWith('stacker') ? 'stacker' : part
  const [cx, cy, cz, half] =
    fitted[key] ??
    (key === 'stacker'
      ? [111, 8, -43, 121]
      : key.startsWith('staging') || key.startsWith('chuteStaging')
        ? [146, 10, -43, 157]
        : key.startsWith('chute')
          ? [112, 9, -43, 120]
          : [64, 10, -43, 66])
  function extra() {
    // Once the lid enters it is the moving part. The chute below it
    // remains visible and should no longer take the hand target.
    return extras.find((o) => o.visible && o.name === 'mod-chuteCover') ?? extras.find((o) => o.visible)
  }
  function carry(
    node: Object3D,
    local: Vector3,
    span: number,
    weight: number,
    kind: 'place' | 'take' | 'remove',
    id: string,
  ): HandFrame {
    const centre = node.localToWorld(local)
    const axis = new Vector3(1, 0, 0).transformDirection(node.matrixWorld)
    const up = new Vector3(0, 1, 0).transformDirection(node.matrixWorld)
    if (axis.x < 0) axis.negate()
    const grips = span
      ? ([-1, 1] as const).map((side) =>
          grip(centre.clone().addScaledVector(axis, side * span), 'support', weight, side, up),
        )
      : [grip(centre, 'support', weight, 1, up)]
    return { grips, marker: marker(kind, centre, 0.058, id) }
  }
  return (pose: InstallPose, remove: boolean): HandFrame | undefined => {
    const { motion: step, progress: t } = pose
    const id = pose.leg + '-' + step
    const lift = step === 'lift'
    if (tool?.visible || (tool && step === 'loosen' && t < 0.07)) {
      const undo = (step === 'loosen') !== remove
      // The tower has separate plate and rail fasteners. Keep a single
      // confirmation per fastener group, never one per turn.
      const point = tool.getWorldPosition(new Vector3())
      // The driver approaches from above. During the click it is still
      // hidden, so register the marker on the plate directly below the tip.
      const plane = module.parent?.getWorldPosition(new Vector3())
      if (plane) point.y = plane.y
      const cue = marker(undo ? 'loosen' : 'tighten', point, 0.042, id + '-driver')
      const weight = tool.visible ? 1 : 0
      return driverFrame(tool, tool.rotation.y, weight, cue)
    }
    if (lift) {
      const index = Math.max(0, Math.min(plates.length - 1, Math.floor((t - 0.12) / 0.24)))
      const tray = plates.slice(index).find((p) => p.visible) ?? plates.find((p) => p.visible) ?? tile
      if (!tray.visible) return
      const weight = smooth(t, 0, 0.18) * (1 - smooth(t, 0.59, 0.96))
      const plate = tray.name.match(/col([13])/i)?.[1]
      const x = plate === '1' ? 22 : plate === '3' ? 106 : 64
      return carry(tray, mm(x, 0, -5), plate ? 0.117 : 0.076, weight, remove ? 'place' : 'remove', id)
    }
    if (step === 'connect' && plugs.length) {
      const plug = plugs[t > 0.505 ? 1 : 0]
      if (!plug?.parent?.visible) return
      const phase = t > 0.505 ? (t - 0.505) / 0.495 : t / 0.505
      const weight = smooth(phase, 0.1, 0.46) * (1 - smooth(phase, 0.82, 1))
      if (weight <= 0) return
      const point = plug.localToWorld(new Vector3(-12, 0, 0))
      const axis = new Vector3(-1, 0, 0).transformDirection(plug.matrixWorld)
      return {
        grips: [grip(point, 'plug', weight, axis.x < 0 ? -1 : 1, axis)],
        marker: marker(remove ? 'remove' : 'connect', point, 0.043, id),
      }
    }
    if (step === 'loosen') return
    const cue = remove ? 'remove' : 'place'
    if (lid?.visible && (step === 'connect' || (step === 'tighten' && t > 0.57))) {
      const u = step === 'connect' ? t : (t - 0.57) / 0.43
      return carry(lid, mm(64, 15, -43), 0, smooth(u, 0, 0.32) * (1 - smooth(u, 0.79, 1)), cue, id + '-lid')
    }
    const detail = extra()
    if (detail && (shared.length || step === 'tighten')) {
      const point =
        detail.name === 'mod-chute' || detail.name === 'mod-chuteCover'
          ? mm(64, 104, 39)
          : detail.name === 'LIFT_OUT_BIN_BODY'
            ? mm(0, 33, 30)
            : mm(64, 20, -43)
      return carry(detail, point, 0, 1, cue, pose.leg + '-extra-' + detail.name)
    }
    if (tower?.visible && (step === 'connect' || step === 'seat')) {
      return carry(
        tower,
        mm(430, 207, -43),
        0.074,
        step === 'connect' ? smooth(t, 0.04, 0.46) : 1 - smooth(t, 0.72, 1),
        cue,
        'tower',
      )
    }
    if (step === 'tighten' || !base.visible || !module.visible) return
    const aligning = step === 'align'
    const weight = aligning ? smooth(t, 0.09, 0.5) : 1 - smooth(t, 0.76, 1)
    if (aligning && t < 0.27 && !remove) return
    return carry(base, mm(cx, cy, cz), half * 0.001, weight, cue, pose.leg + '-module')
  }
}
