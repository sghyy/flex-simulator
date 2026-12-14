import { Vector3, type Group } from 'three'
import type { InstrumentMount } from '../runtime/instruments.ts'
import { leg, type createGantry } from './gantry.ts'
import type { Motion, RigPose } from './instrumentMotion.ts'
import type { buildMachine } from './machine.ts'

type Jaws = { initial: number; closed: Vector3; first: boolean; spread: (mm: number) => void }

// Flex 10.1.0, ot3_calibration.find_slot_center_binary: right, back,
// left, front. Fixed ideal trajectory, including the two verification taps
// per edge. There is no sensor reading, fitted centre, or persisted offset.
function edgeTaps() {
  const taps: { x: number; y: number; z: number }[] = []
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ]) {
    const sign = dx + dy
    const fast = sign < 0
    const iterations = fast ? 6 : 8
    const span = fast ? 3 : 12
    const edge = 10 - 2
    const add = (r: number) => taps.push({ x: dx * r, y: dy * r, z: r < edge ? -0.5 : 0 })
    add(edge)
    for (let i = 1; i < iterations; i++) add(edge - span / 2 ** i)
    const step = span / 2 ** iterations
    add(edge - step - 4 * sign * step)
    add(edge - step + 4 * sign * step)
  }
  return taps
}
const taps = edgeTaps()

export function scanC2(
  { anchors, root }: Pick<ReturnType<typeof buildMachine>, 'anchors' | 'root'>,
  rig: ReturnType<typeof createGantry>,
  mount: InstrumentMount,
  probe: Group,
  tip: () => Vector3,
  head: boolean,
  jaws?: Jaws,
): Motion {
  const slot = anchors.get('C2')
  if (!slot) throw new Error('Missing C2 anchor')
  const centre = slot.localToWorld(new Vector3(0.064, -0.00025, -0.043))
  const start = rig.read()
  const aligned = rig.align(mount, root.localToWorld(jaws?.closed.clone() ?? tip()), centre)
  const stages: { begin: number; end: number; at: (ms: number) => RigPose }[] = []
  let pose = start,
    duration = jaws ? 920 : 0
  const atHeight = (p: RigPose, z: number) => (head ? { ...p, left: z, right: z } : { ...p, [mount]: z })
  // Compress travel and the 36 small strokes separately for the wizard.
  const move = (next: RigPose, speed = 2) => {
    const segment = leg(pose, next, head)
    if (segment) {
      const begin = duration
      duration += segment.duration / speed
      stages.push({ begin, end: duration, at: (ms: number) => segment.at((ms - begin) * speed) })
    }
    pose = next
  }
  const target = (x: number, y: number, z: number) =>
    atHeight({ ...aligned, x: aligned.x + x, y: aligned.y + y }, aligned[mount] + z)
  const up = atHeight(start, 0)
  move(up)
  // Maintenance XY is known. Only the active tool needs to retract.
  move(atHeight(target(13, 13, 0), 0))
  const descent = duration
  move(target(13, 13, 4))
  const macro = duration
  move(target(13, 13, 0), 1)
  move(target(13, 13, 4))
  for (const { x, y, z } of taps) {
    move({ ...pose, x: aligned.x + x, y: aligned.y + y }, 2.7)
    move(target(x, y, 1), 2.7)
    move(target(x, y, z), 2.7)
    move(target(x, y, 1), 2.7)
  }
  const retract = duration
  move(atHeight(pose, 0))
  const high = duration
  // The wizard asks for moveToMaintenancePosition without lowerMountZAxis.
  // Even a head originally lowered to 400 mm returns at its retracted height.
  move(up)
  function samplePose(ms: number) {
    if (ms >= duration) return up
    for (const stage of stages) if (ms <= stage.end) return stage.at(ms)
    return up
  }
  function phase(ms: number, from: number, to: number) {
    const t = Math.max(0, Math.min(1, (ms - from) / (to - from)))
    return t * t * (3 - 2 * t)
  }
  // Look past the outside of the selected jaw. An identical frontal angle
  // would hide the rear pin behind the silver paddle.
  const side = jaws?.first ? 1 : -1
  const close = jaws ? new Vector3(0.098, 0.047, side * 0.05) : new Vector3(-0.065, 0.033, 0.115)
  const wide = jaws ? new Vector3(0.244, 0.035, side * 0.105) : new Vector3(0.078, 0.065, 0.397)
  return {
    duration,
    sample(ms) {
      if (jaws) {
        const width = jaws.initial + (46 - jaws.initial) * phase(ms, 0, 400) - 16 * phase(ms, 470, 900)
        jaws.spread(width)
      }
      rig.apply(samplePose(ms))
      probe.position.copy(tip())
    },
    view(ms) {
      const focus = phase(ms, descent, macro) * (1 - phase(ms, retract, high))
      // During the scan hold the camera still, so the small strokes are visible.
      const travelling = root.localToWorld(probe.position.clone()).add(new Vector3(0, 0.029, 0))
      const detail = centre.clone().add(new Vector3(0, jaws ? 0.01 : 0.021, 0))
      return {
        target: travelling.lerp(detail, focus),
        offset: wide
          .clone()
          .lerp(close, focus)
          .multiplyScalar(jaws ? 1 : 1.65),
      }
    },
  }
}
