import * as T from 'three'
import type { InstallPart, MotionStep } from '../runtime/install.ts'
import { fadeGroup, fasteners, node, stage, type MotionKit } from './installationKit.ts'

const smooth = T.MathUtils.smoothstep
const up = new T.Vector3(0, 1, 0)

// Derive each pose from the unmodified clone. This makes a skipped animation,
// a reverse pass and a normal playback end on the same registered transforms.
function moving(item: T.Object3D, kit: MotionKit) {
  const rest = item.position.clone()
  const fade = fadeGroup(item, kit.paints)
  return (alpha: number, height: number, right = 0, forward = 0) => {
    item.position.copy(rest)
    item.position.x += right
    item.position.y += height
    item.position.z += forward
    fade(alpha)
  }
}

// A few GLBs expose named mounting axes instead of the original tile's
// two screw nodes. In particular the right receiver is 10 mm farther out
// on the chute and vacuum adapters. Use these datums for the driver path.
function deckFasteners(kit: MotionKit, carrier: T.Object3D) {
  const { tile, tool, paints, preview } = kit
  const sides = ['LEFT', 'RIGHT']
  const drive = fasteners(tile, preview, tool, paints)
  const bolts = sides.map((side) => {
    const id = 'DECK_INSTALL_SCREW_' + side
    const original = preview.children.find((child) => child.name === id)!
    const installed = carrier.getObjectByName(id)
    const datum =
      carrier.getObjectByName(side + '_DECK_SCREW_AXIS_ANCHOR') ??
      carrier.getObjectByName('ADAPTER_DECK_FASTENER_' + side + '_AXIS_ANCHOR') ??
      carrier.getObjectByName('READER_' + side + '_FRAME_MOUNT_ANCHOR')
    const start = original.position.clone()
    const offset = new T.Vector3()
    if (datum) {
      preview.worldToLocal(datum.getWorldPosition(offset))
      // The mount datum is 5 mm below the plate's top plane.
      offset.y += 0.005
      offset.sub(start)
    }
    return { original, start, offset, installed }
  })
  const countersunk = carrier.getObjectByName('ADAPTER_RIGHT_DECK_SCREW')
  const delta = new T.Vector3()
  return (time: number, fixing: number) => {
    for (const { original, start } of bolts) original.position.copy(start)
    drive(time < 1 ? time : 1 - fixing)
    if (fixing > 0) {
      const fraction = (tool.position.x - bolts[0].start.x) / (bolts[1].start.x - bolts[0].start.x)
      tool.position.add(delta.lerpVectors(bolts[0].offset, bolts[1].offset, fraction))
      for (const { original, offset } of bolts) original.position.add(offset)
    }
    for (const { original, installed } of bolts) {
      if (fixing === 1) original.visible = false
      if (installed) installed.visible = fixing === 1
    }
    if (countersunk) countersunk.visible = fixing === 1
  }
}

// The shuttle covers all four rail fasteners in its normal display position.
// Keep it at the exported stowed datum until the last tool withdrawal.
function towerTrack(kit: MotionKit, tower: T.Object3D, withAccessory: boolean) {
  const { tool } = kit
  const place = moving(tower, kit)
  const carriage = node(tower, 'SHUTTLE_X_CARRIAGE')
  const home = node(tower, 'SHUTTLE_HOME_DATUM_ANCHOR').position
  const stowed = node(tower, 'SHUTTLE_STOWED_DATUM_ANCHOR').position
  const rest = carriage.position.x
  const toolFade = fadeGroup(tool, kit.paints)
  const heads = [1, 2, 4, 3].map((id) => {
    const screw = node(tower, 'TRACK_CAPTIVE_SCREW_' + id)
    return { screw, rest: screw.position.clone(), spin: screw.quaternion.clone() }
  })
  const axis = new T.Quaternion()
  const turns = -Math.PI * 3
  return (time: number) => {
    // Slide the whole rigid tower through the selected row's side aperture.
    // Clear the 8 mm locating pins, then lower the feet to bench level.
    const slide = smooth(time, 3.16, 4.52)
    const down = smooth(time, 4.52, 4.98)
    place(smooth(time, 3.01, 3.4), 0.012 * (1 - down), 0.218 * (1 - slide))
    const lock = (time - 5) / (withAccessory ? 0.76 : 1)
    carriage.position.x = rest + (stowed.x - home.x) * (1 - smooth(lock, 0.82, 1))
    const cycle = (lock / 0.83) * heads.length
    for (const [i, { screw, rest, spin }] of heads.entries()) {
      const twist = smooth(cycle - i, 0.2, 0.67)
      screw.position.copy(rest)
      screw.position.y += 0.0024 * (1 - twist)
      screw.quaternion.copy(spin).multiply(axis.setFromAxisAngle(up, turns * (twist - 1)))
    }
    if (time < 5) return
    const index = T.MathUtils.clamp(Math.floor(cycle), 0, heads.length - 1)
    const t = cycle - index
    const here = heads[index].screw
    const next = heads[Math.min(heads.length - 1, index + 1)].screw
    const reach = smooth(t, 0, 0.2) * (1 - smooth(t, 0.67, 0.845))
    // Local coordinates in the tower's exported unrotated track assembly.
    tool.position.lerpVectors(here.position, next.position, smooth(t, 0.845, 1))
    tool.position.y = T.MathUtils.lerp(0.062, here.position.y - 0.0001, reach)
    tool.rotation.y = turns * (index + smooth(t, 0.2, 0.67))
    toolFade(smooth(cycle, 0, 0.12) * (1 - smooth(cycle, 3.76, 3.95)))
  }
}

// The light source is a separate lid. Its receiving contacts mate to the
// detector and the final inspection pose parks it on the fourth-column dock.
function readerLid(kit: MotionKit) {
  const lid = moving(node(kit.module, 'mod-readerLid'), kit)
  const detector = node(kit.module, 'READER_LID_SEATED_ORIGIN_ANCHOR')
  const parked = node(kit.module, 'LID_DOCK_ORIGIN_ANCHOR')
  const travel = parked.position.x - detector.position.x
  return (time: number, baseHeight: number) => {
    const seat = smooth(time, 3.27, 3.98)
    const lift = smooth(time, 5.57, 5.72)
    const shift = smooth(time, 5.7, 5.89)
    const dock = smooth(time, 5.87, 6)
    lid(
      smooth(time, 3.01, 3.32),
      baseHeight + 0.081 * (1 - seat) + 0.05 * (lift - dock),
      travel * (shift - 1),
    )
  }
}

function attachments(kit: MotionKit, only: boolean) {
  const { module, sharedFiles } = kit
  const parts: ((progress: number) => void)[] = []
  for (const name of [
    'mod-magnetic',
    'mod-chute',
    'mod-chuteCover',
    'mod-collar',
    'mod-collarTall',
    'mod-spacerShort',
    'mod-spacerTall',
    'LIFT_OUT_BIN_BODY',
  ]) {
    const part = module.getObjectByName(name)
    if (!part || sharedFiles?.includes(name)) continue
    const place = moving(part, kit)
    parts.push((progress: number) => {
      if (name === 'mod-chute') {
        // Slide in from the front beyond the table lip. The downspout stays
        // outside the cabinet and never passes through the table top.
        const end = module.getObjectByName('mod-chuteCover') ? 0.68 : 1
        const t = progress / end
        place(smooth(t, 0, 0.25), 0.061 * (1 - smooth(t, 0.55, 1)), 0, 0.137 * (1 - smooth(t, 0.06, 0.65)))
      } else {
        const start = name === 'mod-chuteCover' && !only ? 0.54 : 0
        const t = (progress - start) / (1 - start)
        const hover = name === 'LIFT_OUT_BIN_BODY' ? 0.154 : 0.099
        place(smooth(t, 0, 0.25), hover * (1 - smooth(t, 0.11, 1)))
      }
    })
  }
  return (progress: number) => {
    for (const place of parts) place(progress)
  }
}

export function fixtureMotion(kit: MotionKit, part: InstallPart) {
  const { module, tile, tool } = kit
  const only = !!kit.sharedFiles?.length
  const extras = attachments(kit, only)
  if (only) {
    // Shared plate, window, tower or chute are never lifted just to change
    // a collar, cover or magnetic block.
    tile.visible = tool.visible = false
    return (step: MotionStep, progress: number) => {
      extras(step === 'align' ? progress * 0.32 : step === 'seat' ? 0.32 + 0.68 * progress : 1)
    }
  }
  const base = module.children[0]
  const driver = deckFasteners(kit, base)
  const lift = moving(tile, kit)
  const place = moving(base, kit)
  const tower = module.getObjectByName('mod-tower')
  const combo = part !== 'stacker'
  const track = tower && towerTrack(kit, tower, combo)
  const lid = part === 'reader' && readerLid(kit)
  const hasExtra = lid || part === 'trash' || module.children.length > 1
  return (step: MotionStep, progress: number) => {
    const time = stage[step] + progress
    lift(1 - smooth(time, 1.46, 1.93), 0.087 * smooth(time, 1, 1.98))
    const hover = (lid ? 0.095 : 0.074) + 0.032 * (1 - smooth(time, 2, 2.98))
    const drop = track ? smooth(time, 2.02, 2.36) : smooth(time, 4, 4.98)
    const height = hover * (1 - drop)
    place(smooth(time, 2.01, track ? 2.15 : 2.48), height)
    // The lower plate has to be fixed before the tower covers the right socket.
    const end = hasExtra ? 0.57 : 1
    const fixing = track ? (time - 2.36) / 0.64 : (time - 5) / end
    driver(time, T.MathUtils.clamp(fixing, 0, 1))
    track?.(time)
    if (lid) lid(time, height)
    const start = track ? 0.76 : end
    if (start < 1) extras((time - 5 - start) / (1 - start))
  }
}
