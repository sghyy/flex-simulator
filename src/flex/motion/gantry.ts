import hw from '../data/hardware.ts'
export type RigPose = { x: number; y: number; left: number; right: number; extension: number }
export type SlideAxis = 'leftZ' | 'rightZ' | 'extensionZ'
export type RigAxis = 'x' | 'y' | SlideAxis
// Flex 10.1.0 ot3api.AXES_IN_HOMING_ORDER and Axis.ot3_mount_axes().
// This is the order of the five visible axes, independent of request order.
export const rigAxes = ['rightZ', 'leftZ', 'extensionZ', 'x', 'y'] as const
const poseFields = { rightZ: 'right', leftZ: 'left', extensionZ: 'extension', x: 'x', y: 'y' } as const
type Service = 'front' | 'front96' | 'lower96'
export type Move = Service | 'plateReady' | 'plateRelease' | 'lockCarriage' | 'home'

export const home: RigPose = { x: 0, y: 0, left: 0, right: 0, extension: 0 }
const { gantry, carriage, left } = hw.mounts
// Flex 10.1.0 move_to_maintenance_position.py targets the LEFT mount critical
// point even for a right pipette or gripper. Poses are signed mm from home.
const front = {
  x: 0 - (carriage[0] + left[0]),
  y: 110 - (gantry[1] + left[1]),
}
const headHeight = 400 - (carriage[2] + left[2])
const plateLeft = -215 + 5
export const plateRight = -215 + 20 // public flow, without internal96chAttach

export function atServicePosition(p: RigPose, mode: Service): boolean {
  const l = mode === 'front96' ? plateLeft : mode === 'lower96' ? headHeight : 0
  const r = mode === 'front96' ? plateRight : l
  return (
    Math.max(
      Math.abs(p.x - front.x),
      Math.abs(p.y - front.y),
      Math.abs(p.left - l),
      Math.abs(p.right - r),
      Math.abs(p.extension),
    ) <= 0.01
  )
}

// Visual trapezoidal profiles using defaults_ot3.py axis limits. A short leg
// never hits cruise speed. All moving axes share one normalized path clock.
export function leg(a: RigPose, b: RigPose, hasHead: boolean, limit = Infinity) {
  const dx = Math.abs(b.x - a.x)
  const dy = Math.abs(b.y - a.y)
  const dz = Math.max(Math.abs(b.left - a.left), Math.abs(b.right - a.right))
  const de = Math.abs(b.extension - a.extension)
  if (!dx && !dy && !dz && !de) return
  const accel = Math.min((hasHead ? 700 : 800) / dx, 600 / dy, 150 / dz, 150 / de)
  const speed = Math.min(
    // A recorded speed limits this entire line, including pure vertical legs.
    limit / Math.hypot(dx, dy, dz, de),
    400 / Math.hypot(dx, dy),
    350 / dx,
    300 / dy,
    (hasHead ? 35 : 100) / dz,
    50 / de,
    Math.sqrt(accel),
  )
  const ramp = speed / accel
  const seconds = 1 / speed + ramp
  const duration = seconds * 1000
  function at(ms: number) {
    if (ms <= 0) return a
    if (ms >= duration) return b
    const t = ms / 1000
    const u =
      t < ramp
        ? 0.5 * accel * t * t
        : t > seconds - ramp
          ? 1 - 0.5 * accel * (seconds - t) ** 2
          : speed * (t - ramp / 2)
    const mix = (key: keyof RigPose) => a[key] + (b[key] - a[key]) * u
    return { x: mix('x'), y: mix('y'), left: mix('left'), right: mix('right'), extension: mix('extension') }
  }
  return { duration, at }
}

export function travel(
  start: RigPose,
  name: Move | 'retract',
  loaded: boolean,
  linked = loaded,
  selected?: readonly RigAxis[],
) {
  let end = { ...start }
  const steps: NonNullable<ReturnType<typeof leg>>[] = []
  function move(change: Partial<RigPose>) {
    const next = { ...end, ...change }
    // With the bridge attached, the right drive runs free of the visible
    // carriage. A rightZ-only command cannot bend or separate the bridge.
    if (linked) next.right = next.left
    const step = leg(end, next, loaded)
    if (step) steps.push(step)
    end = next
  }
  if (name === 'retract' || name === 'home' || name === 'front' || name === 'front96' || name === 'lower96') {
    for (const axis of rigAxes) {
      if (name === 'retract' && (axis === 'x' || axis === 'y')) break
      // Empty lists and omitted axes have the same effect in OT3API.home.
      if (!selected?.length || selected.includes(axis)) move({ [poseFields[axis]]: 0 })
    }
  }
  if (name === 'plateReady' || name === 'lockCarriage') move({ right: 0 })
  if (name !== 'retract' && name !== 'home' && name !== 'lockCarriage') {
    move({ left: 0 })
    move(front)
    if (name === 'front96' || name === 'plateRelease') {
      move({ left: plateLeft })
      move({ right: plateRight })
    }
    if (name === 'lower96' || name === 'plateReady') move({ left: headHeight })
  }
  const duration = steps.reduce((ms, s) => ms + s.duration, 0)
  return {
    duration,
    end,
    at(ms: number) {
      for (const step of steps) {
        if (ms <= step.duration) return step.at(ms)
        ms -= step.duration
      }
      return end
    },
  }
}
