import { Vector3, type Object3D } from 'three'
import hw from '../data/hardware.json' with { type: 'json' }
import type { InstrumentMount } from '../runtime/instruments.ts'
import type { Motion, RigPose } from './instrumentMotion.ts'
import type { buildMachine } from './machine.ts'

type Machine = Pick<ReturnType<typeof buildMachine>, 'anchors' | 'root' | 'installed'>
type Service = 'front' | 'front96' | 'lower96'
type Move = Service | 'plateReady' | 'plateRelease' | 'lockCarriage' | 'home'

const home: RigPose = { x: 0, y: 0, left: 0, right: 0, extension: 0 }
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
export function leg(a: RigPose, b: RigPose, hasHead: boolean) {
  const dx = Math.abs(b.x - a.x)
  const dy = Math.abs(b.y - a.y)
  const dz = Math.max(Math.abs(b.left - a.left), Math.abs(b.right - a.right))
  const de = Math.abs(b.extension - a.extension)
  if (!dx && !dy && !dz && !de) return
  const accel = Math.min((hasHead ? 700 : 800) / dx, 600 / dy, 150 / dz, 150 / de)
  const speed = Math.min(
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

export function createGantry({ anchors, root, installed }: Machine) {
  const hasHead = () => [...installed.values()].some((o) => o.name === 'head200' || o.name === 'head1000')
  let linked = hasHead()
  let current = home
  const rest = new WeakMap<Object3D, number>()

  function read() {
    return { ...current }
  }

  function apply(p: RigPose) {
    const x = anchors.get('extension')?.parent
    const y = x?.parent
    const l = anchors.get('left')?.parent
    const r = anchors.get('right')?.parent
    if (!x || !y || !l || !r) throw new Error('Missing Flex gantry mounts')
    current = { ...p, right: linked ? p.left : p.right }
    x.position.x = (carriage[0] + current.x) * 0.001
    y.position.z = -(gantry[1] + current.y) * 0.001
    l.position.y = current.left * 0.001
    r.position.y = current.right * 0.001
    // Only the gripper slide moves. The two jaw assets are siblings of the
    // slide; their opening along local Z belongs to the probe animation.
    for (const tool of installed.values()) {
      if (tool.name !== 'grip') continue
      for (const child of tool.children) {
        if (!['zLift', 'jawLeft', 'jawRight'].includes(child.name)) continue
        if (!rest.has(child)) rest.set(child, child.position.y)
        child.position.y = rest.get(child)! + current.extension * 0.001
      }
    }
    y.updateWorldMatrix(true, true)
  }

  function setLinked(value: boolean) {
    linked = value
    if (linked && current.right !== current.left) apply(current)
  }

  function align(mount: InstrumentMount, fromWorld: Vector3, toWorld: Vector3): RigPose {
    const delta = root.worldToLocal(toWorld.clone()).sub(root.worldToLocal(fromWorld.clone()))
    const p = read()
    p.x += delta.x * 1000
    p.y -= delta.z * 1000
    p[mount] += delta.y * 1000
    if (linked && mount !== 'extension') p.right = p.left = p[mount]
    return p
  }

  function motion(name: Move): Motion {
    let end = read()
    const loaded = hasHead()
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
    if (name === 'home' || name === 'front' || name === 'front96' || name === 'lower96') {
      // ot3api.AXES_IN_HOMING_ORDER, for the five axes drawn here.
      move({ right: 0 })
      move({ left: 0 })
      move({ extension: 0 })
      move({ x: 0 })
      move({ y: 0 })
    }
    if (name === 'plateReady' || name === 'lockCarriage') move({ right: 0 })
    if (name !== 'home' && name !== 'lockCarriage') {
      move({ left: 0 })
      move(front)
      if (name === 'front96' || name === 'plateRelease') {
        move({ left: plateLeft })
        move({ right: plateRight })
      }
      if (name === 'lower96' || name === 'plateReady') move({ left: headHeight })
    }
    const duration = steps.reduce((ms, s) => ms + s.duration, 0)
    const close = name === 'plateReady' || name === 'plateRelease' || name === 'lockCarriage'
    const shot = close
      ? {
          target: root.localToWorld(new Vector3(0.032, 0.39, -0.11)),
          offset: new Vector3(0.135, -0.094, 0.9),
        }
      : {
          // Keep the carriage in sight behind the protruding touch panel.
          target: root.localToWorld(new Vector3(0.234, 0.405, -0.225)),
          offset: new Vector3(-0.284, -0.28, 1.22),
        }
    return {
      duration,
      sample(ms) {
        if (ms < duration) {
          for (const step of steps) {
            if (ms <= step.duration) return apply(step.at(ms))
            ms -= step.duration
          }
        }
        apply(end)
      },
      view: () => shot,
    }
  }

  function reset() {
    linked = hasHead()
    apply(home)
  }
  return { read, apply, align, setLinked, motion, reset }
}
