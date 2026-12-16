import type { CarryPlan } from '../motion/carry.ts'
import { parentOf } from '../runtime/assembly.ts'
import { createGantry } from './gantry.ts'
import { projectJoint } from './jointProjection.ts'
import type { buildMachine } from './machine.ts'

type Machine = Pick<ReturnType<typeof buildMachine>, 'anchors' | 'installed' | 'root'>

/** The logical grip follows the motion plan. Keep the original mesh parent and
 * every nested object until the engine accepts the whole placement. */
export function carry(machine: Machine, plan: CarryPlan) {
  const { installed, anchors } = machine
  const { id, gripId, next, from, to, fromMm, localStartMm, localEndMm } = plan
  const item = installed.get(id)
  const grip = installed.get(gripId)
  function owner(slot: string) {
    const parent = parentOf(slot)
    return parent ? installed.get(next[parent]!.id) : anchors.get(slot)
  }
  const holder = owner(to)
  if (!item?.parent || !grip || !holder || grip.name !== 'grip') throw new Error('Missing carry models')
  const start = item.parent
  const rig = createGantry(machine)
  let committed = false
  const current = () =>
    installed.get(id) === item &&
    item.parent === start &&
    start === owner(from) &&
    (!item.userData.slot || item.userData.slot === from)
  const check = () => {
    if (!current() || installed.get(gripId) !== grip || holder !== owner(to)) {
      throw new Error('Stale carry projection')
    }
  }
  check()

  const project = (ms: number) => {
    const { pose, positionMm, jawWidthMm } = plan.at(ms)
    rig.apply(pose)
    projectJoint(grip, 'jaws', jawWidthMm)
    const [x, y, z] = localStartMm
    item.position.set(
      (x + (positionMm[0] - fromMm[0])) / 1000,
      (z + (positionMm[2] - fromMm[2])) / 1000,
      -(y + (positionMm[1] - fromMm[1])) / 1000,
    )
  }
  const sample = (ms: number) => {
    if (committed) return
    check()
    project(ms)
  }
  const reset = () => {
    // A replacement projection may already own this mesh. Never overwrite
    // its new attachment when a cancelled clip is unwound.
    if (!committed && current()) project(0)
  }
  const commit = () => {
    if (committed) return
    sample(plan.duration)
    const [x, y, z] = localEndMm
    holder.add(item)
    item.position.set(x / 1000, z / 1000, -y / 1000)
    item.traverse((child) => {
      const slot = child.userData.slot
      child.userData.slot =
        typeof slot === 'string' && slot.startsWith(from + '+') ? to + slot.slice(from.length) : to
    })
    // Fourth-column markers are owned by their fixed parent. Moving labware
    // only affects their vacancy, never the plate's identity or wiring.
    for (const slot of [from, to]) {
      if (!slot.endsWith('4')) continue
      const target = anchors.get(slot)?.getObjectByName('pick.' + slot)
      if (target) target.userData.empty = !next[slot]
    }
    item.updateWorldMatrix(true, true)
    committed = true
  }
  return { duration: plan.duration, sample, reset, commit }
}
