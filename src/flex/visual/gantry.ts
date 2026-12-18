import { Vector3, type Object3D } from 'three'
import hw from '../data/hardware.ts'
import type { InstrumentMount } from '../runtime/instruments.ts'
import type { Motion, RigPose } from './instrumentMotion.ts'
import type { buildMachine } from './machine.ts'

import { home, travel, type Move } from '../motion/gantry.ts'
type Machine = Pick<ReturnType<typeof buildMachine>, 'anchors' | 'root' | 'installed'>
export { atServicePosition, plateRight, leg } from '../motion/gantry.ts'
const { gantry, carriage } = hw.mounts
// Commands and maintenance each create a rig. The neutral slide offset belongs
// to the GLB node, even when the previous command stopped below home.
const rest = new WeakMap<Object3D, number>()

export function createGantry({ anchors, root, installed }: Machine) {
  const hasHead = () => [...installed.values()].some((o) => o.name === 'head200' || o.name === 'head1000')
  let linked = hasHead()
  let current = home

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

  function motion(name: Move, path = travel(read(), name, hasHead(), linked)): Motion {
    const { duration, at } = path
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
        apply(at(ms))
      },
      view: () => shot,
    }
  }

  function reset() {
    linked = hasHead()
    apply(home)
  }
  return { read, apply, align, setLinked, motion, reset, get linked() { return linked } }
}
