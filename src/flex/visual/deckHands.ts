import { MathUtils, Vector3, type Object3D } from 'three'
import type { InstallPart, InstallPose } from '../runtime/install.ts'
import { contactPhase, driverFrame, grip, marker, type HandFrame } from './manualAction.ts'
import { solidPreview } from './installationKit.ts'

const smooth = MathUtils.smoothstep
const mm = (x: number, y: number, z: number) => new Vector3(x, y, z).multiplyScalar(0.001)

// Centre and half span (mm) in each source GLB. Grip the two caddy bars,
// the lips of flat parts and the corner rails of the tower. Only actual
// carrier transforms, including roll and the half-turn, enter the IK.
type Handles = [number, number, number, number]
const handles: Record<string, Handles> = {
  temperature: [21.75, 15, -43, 111.75],
  shaker: [37.5, 15, -43, 101],
  cycler: [23.5, 12, -137, 117.5],
  reader: [143, 9, -43, 149],
  vacuum: [140, 17, -43, 151],
  trash: [0, 18, 0, 116],
  magnetic: [64, 43, -43, 67],
  stacker: [111, 8, -43, 121],
  staging: [146, 10, -43, 157],
  chute: [112, 9, -43, 120],
  tower: [419, 207, -43, 70],
  lid: [72, 24, -43, 74],
  'mod-magnetic': [64, 43, -43, 67],
  'mod-chute': [64, 103, 34, 77],
  'mod-chuteCover': [64, 111, 24, 77],
  'mod-collar': [64, 27, -43, 74],
  'mod-collarTall': [64, 53, -43, 74],
  'mod-spacerShort': [64, 20, -43, 64],
  'mod-spacerTall': [64, 28, -43, 64],
  // Pivot at the bottom of the nested mesh, 133 mm below the parent.
  LIFT_OUT_BIN_BODY: [0, 166, 25, 118],
}

function pair(node: Object3D, bars: Handles, weight: number, approaching: boolean) {
  const [x, y, z, span] = bars
  const centre = node.localToWorld(mm(x, y, z))
  const axis = new Vector3(1, 0, 0).transformDirection(node.matrixWorld)
  const up = new Vector3(0, 1, 0).transformDirection(node.matrixWorld)
  const rail = new Vector3(0, 0, 1).transformDirection(node.matrixWorld)
  // The selection marker is centred on the hardware. The grasp itself
  // belongs to the top tube of each U-shaped ear, not the empty aperture.
  const top = bars === handles.temperature ? 29 : bars === handles.cycler ? 21.5 : undefined
  if (axis.x < 0) axis.negate()
  const grips = ([-1, 1] as const).map((side) => {
    const localLeft = side * node.matrixWorld.elements[0] < 0
    const height = top ?? (localLeft && bars === handles.shaker ? 28 : localLeft && bars === handles.reader ? 17 : undefined)
    const contact = centre.clone().addScaledVector(axis, side * span * 0.001)
    // The magnetic block is only 45 mm tall, with almost no clearance
    // below its rim on the stack plate. Offset the *centre of the curled
    // glove* from the front lip. The right palm clears the adjacent rail.
    if (bars === handles.magnetic || bars === handles['mod-magnetic']) {
      contact.addScaledVector(axis, -side * 0.030)
        .addScaledVector(up, 0.025)
        .addScaledVector(rail, 0.089 + side * 0.003)
    }
    if (height) contact.addScaledVector(up, (height - y) * 0.001)
    return grip(
      contact, height ? 'bar' : 'support', weight, side, height ? rail : up, 0,
      side === 1 ? 'lead' : 'brace', contactPhase(weight, approaching),
    )
  })
  return { centre, grips }
}

function plateHandles(plate: Object3D): Handles {
  if (plate.name === 'Install.AccessPanel') return [21, 18, -396, 90]
  const column = plate.name.match(/col([13])/i)?.[1]
  // Lift the front lip inside both corners. Reaching around the outer
  // edges would put the cuffs against the front posts in row D.
  return column ? [column === '1' ? 22 : 106, 19, 26, 80] : [64, 19, 26, 52]
}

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
  const plateOrigins = plates.map((plate) => plate.position.y)
  const extras = Object.keys(handles)
    .filter((name) => (name.startsWith('mod-') || name === 'LIFT_OUT_BIN_BODY') && !shared.includes(name))
    .map((name) => module.getObjectByName(name))
    .filter((o): o is Object3D => !!o)
  const key = part.startsWith('vacuum') ? 'vacuum'
    : part.startsWith('stacker') ? 'stacker'
    : part.startsWith('staging') || part.startsWith('chuteStaging') ? 'staging'
    : part.startsWith('chute') ? 'chute' : part
  const carrier = handles[key] ?? plateHandles(tile)

  return (pose: InstallPose, remove: boolean): HandFrame | undefined => {
    const { motion: step, progress: t } = pose
    const id = pose.leg + '-'
    // A moving payload remains opaque while held. The original automatic
    // fades are sampled independently on the next timeline update.
    function carry(
      node: Object3D,
      bars: Handles,
      name: string,
      weight: number,
      departing: boolean,
      toBench = remove,
    ): HandFrame {
      const { centre, grips } = pair(node, bars, weight, toBench)
      const solid = () => solidPreview(node)
      solid()
      return {
        grips, payload: node, solid, departing,
        marker: marker(toBench ? 'remove' : 'place', centre, 0.058, id + name),
      }
    }

    if (tool?.visible || (tool && step === 'loosen' && t < 0.07)) {
      const undo = (step === 'loosen') !== remove
      const point = tool.getWorldPosition(new Vector3())
      const plane = module.parent?.getWorldPosition(new Vector3())
      if (plane) point.y = plane.y
      const cue = marker(undo ? 'loosen' : 'tighten', point, 0.042, id + step + '-driver')
      // Keep the bracing hand on a front lip, away from both screw heads.
      // A tower is driven through its inner rail, not the outside hopper.
      const old = step === 'loosen'
      // A retained cycler plate cannot be the support for a removed one.
      const plate = plates[0] ?? tile
      const braced = old ? plate : base
      const [x, y, z, half] = old ? plateHandles(plate) : carrier
      const flipped = braced.matrixWorld.elements[0] < 0 ? -1 : 1
      // The outboard tower rail is to the right of all four screws. The
      // left hand bears on the inboard plate to avoid crossing the driver.
      const at = tower && step === 'tighten' ? mm(98, 40, 28)
        : old ? mm(x - half, y, z)
        : mm(x - flipped * (half - 31), Math.max(y, 25), z + flipped * (key === 'cycler' ? 152 : 60))
      const anchor = braced.localToWorld(at)
      const up = new Vector3(0, 1, 0).transformDirection(braced.matrixWorld)
      // Brace the rolled front corner on the left bank. The broader lip
      // of the original tile needs more room under the palm. Angle the
      // heel out to clear the fascia on the way to the outer screw.
      if (key === 'temperature' && base.matrixWorld.elements[0] > 0) {
        anchor.y += old ? 0.030 : 0.012
        anchor.z += old ? 0.018 : 0.021
        // On the front row of caddies the near face is accessible.
        // Roll the palm onto that face instead of reaching back across
        // the rim, especially when the working hand changes screws.
        if (!old && anchor.z > -0.13) up.set(0.35, 1, 0.2).normalize()
        else up.set(0.25, 1, -0.30).normalize()
      }
      const travel = step === 'align' ? (t - 0.36) / 0.64 : step === 'tighten'
        ? t / (tower ? (extras.length ? 0.76 : 1) * 0.83
          : part === 'cycler' ? 0.7 : lid || extras.length ? 0.57 : 1)
        : t
      const weight = smooth(travel, 0, 0.09) * (1 - smooth(travel, 0.9, 1))
      const approaching = (travel < 0.5) !== remove
      const brace = grip(anchor, 'support', weight, -1, up, 0.28, 'brace', contactPhase(weight, approaching))
      return driverFrame(tool, tool.rotation.y, weight, cue, brace, approaching)
    }
    if (step === 'lift') {
      // The automatic cycler reveal overlaps three departing panels. With
      // one pair of hands only one can move at a time. Preserve the same
      // endpoint per panel, with a separately selectable transfer for each.
      const count = Math.max(1, plates.length)
      const i = Math.min(count - 1, Math.floor(t * count))
      const u = t * count - i
      if (part === 'cycler') {
        plates.forEach((plate, n) => {
          plate.visible = n >= i
          plate.position.y = plateOrigins[n] + (i === n ? 0.083 * smooth(u, 0.07, 0.68) : 0)
          if (n >= i) solidPreview(plate)
        })
      }
      const tray = plates[i] ?? tile
      if (!tray.visible) return
      return carry(tray, plateHandles(tray), 'tile-' + i, smooth(u, 0, 0.18), !remove && u >= 0.64, !remove)
    }
    if (step === 'connect' && plugs.length) {
      // During plug exchange the opposite hand stays on the same bar.
      // The active hand follows the visible connector, never a hidden lead.
      const { grips } = pair(base, carrier, 1, false)
      const left = base.matrixWorld.elements[0] >= 0
      const side = left ? -1 : 1
      const brace = grips[left ? 1 : 0]
      const free = grips[left ? 0 : 1]
      brace.role = 'brace'
      free.role = 'lead'
      const plug = plugs[t > 0.505 ? 1 : 0]
      if (!plug?.parent?.visible) return { grips }
      const point = plug.localToWorld(new Vector3(-12, 0, 0))
      const axis = new Vector3(-1, 0, 0).transformDirection(plug.matrixWorld)
      const cue = marker(remove ? 'remove' : 'connect', point, 0.043, id + 'cables')
      // Wait on the handles before either stroke. The actual hand-off
      // starts only after the prompt, including during reverse playback.
      const ease = smooth(t, 0.17, 0.31) * (1 - smooth(t, 0.82, 0.965))
      // Lift the glove inboard before changing from a wrap to a pinch.
      // Otherwise the longer fingertip reach puts the cuff into the post.
      const clear = smooth(t, 0.104, 0.196) * (1 - smooth(t, 0.94, 0.99))
      if (clear > 0) {
        free.point.x -= side * 0.018 * clear
        free.point.y += 0.024 * clear
        free.phase = contactPhase(1 - clear, (t > 0.5) !== remove)
      }
      if (ease <= 0) return { grips, marker: t > 0.1 && t < 0.999 ? cue : undefined }
      // The gripped ends of the two leads overlap briefly at the hand-off.
      if (t > 0.44 && t < 0.56 && plugs.every((p) => p.parent?.visible)) {
        const mix = smooth(t, 0.44, 0.56)
        point.lerp(plugs[t > 0.505 ? 0 : 1].localToWorld(new Vector3(-12, 0, 0)), t > 0.505 ? 1 - mix : mix)
        point.x += side * 0.035 * Math.sin(Math.PI * mix)
      }
      const target = free.point.clone().lerp(point, ease)
      target.x += side * 0.038 * Math.sin(Math.PI * ease)
      const lead = grip(target, 'plug', 1, side, axis, 0, 'lead',
        contactPhase(ease, (t < 0.5) !== remove))
      return { grips: [lead, brace], marker: cue }
    }
    if (step === 'loosen' || !module.visible) return
    if (lid?.visible && (step === 'connect' || (step === 'tighten' && t > 0.57))) {
      if (step === 'connect')
        return carry(lid, handles.lid, 'lid', 1 - smooth(t, 0.86, 1), remove && t < 0.24)
      const u = (t - 0.57) / 0.43
      const w = smooth(u, 0, 0.12) * (1 - smooth(u, 0.86, 1))
      const { centre, grips } = pair(lid, handles.lid, w, (u < 0.5) !== remove)
      // This move stays on the device. It is not a second bench pickup.
      return { grips, marker: marker('place', centre, 0.058, id + 'lid-dock') }
    }
    if (shared.length || step === 'tighten') {
      const detail = extras.find((o) => o.visible && o.name === 'mod-chuteCover') ?? extras.find((o) => o.visible)
      if (!detail) return
      const start = tower ? 0.76 : 0.57
      const progress = shared.length ? (step === 'align' ? t * 0.32 : 0.32 + t * 0.68) : (t - start) / (1 - start)
      const u = shared.length ? progress
        : detail.name === 'mod-chuteCover' ? (progress - 0.54) / 0.46
        : detail.name === 'mod-chute' && extras.length > 1 ? progress / 0.54 : progress
      return carry(detail, handles[detail.name], 'extra-' + detail.name, 1 - smooth(u, 0.82, 1), remove && u < 0.25)
    }
    if (tower && (step === 'connect' || step === 'seat')) {
      if (!tower.visible) return
      return carry(tower, handles.tower, 'tower', step === 'connect' ? 1 : 1 - smooth(t, 0.8, 1),
        remove && step === 'connect' && t < 0.20)
    }
    if (!base.visible || (tower && step === 'align' && t >= 0.36)) return
    const weight = step === 'align' ? (tower ? 1 - smooth(t, 0.27, 0.36) : 1)
      : 1 - smooth(t, 0.83, 1)
    return carry(base, carrier, 'module', weight, remove && step === 'align' && t < (tower ? 0.15 : 0.24))
  }
}
