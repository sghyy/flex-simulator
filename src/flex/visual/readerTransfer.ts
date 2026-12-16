import type { Group } from 'three'
import hw from '../data/hardware.ts'
import registration from '../../../data/visual/registration.json' with { type: 'json' }
import type { ReaderTransferPlan } from '../motion/readerTransfer.ts'
import { createGantry } from './gantry.ts'
import { projectJoint } from './jointProjection.ts'
import type { buildMachine } from './machine.ts'

type Machine = Pick<ReturnType<typeof buildMachine>, 'root' | 'anchors' | 'installed'>

/** The plan owns the moving lid's logical parent. Keep the asset under its reader
 * so seeking, skipping or cancelling never changes the GLB hierarchy. */
export function readerTransfer(machine: Machine, reader: Group, grip: Group, plan: ReaderTransferPlan) {
  const installed = [...machine.installed]
  const gripId = installed.find(([, model]) => model === grip)?.[0]
  const readerId = installed.find(([, model]) => model === reader)?.[0]
  if (
    !gripId ||
    !readerId ||
    grip.name !== 'grip' ||
    reader.name !== 'reader' ||
    grip.parent !== machine.anchors.get('extension') ||
    !grip.getObjectByName('jawLeft') ||
    !grip.getObjectByName('jawRight')
  )
    throw new Error('Reader transfer requires a mounted Flex gripper and reader')
  if (reader.userData.slot && reader.userData.slot !== plan.slot) throw new Error('Reader position changed')
  const lid = reader.getObjectByName(registration.reader.lid)
  if (!lid || lid.parent !== reader) throw new Error('Missing or misplaced reader lid')
  const rig = createGantry(machine)
  const [x, y, z] = hw.mounts[plan.slot as keyof typeof hw.mounts]

  const sample = (ms: number) => {
    // A stale clip must never apply its rig pose to a replacement gripper.
    if (
      machine.installed.get(gripId) !== grip ||
      machine.installed.get(readerId) !== reader ||
      grip.parent !== machine.anchors.get('extension') ||
      lid.parent !== reader ||
      (reader.userData.slot && reader.userData.slot !== plan.slot)
    )
      throw new Error('Reader transfer attachment changed')
    const { pose, jawWidthMm, lidMm } = plan.at(ms)
    rig.apply(pose)
    projectJoint(grip, 'jaws', jawWidthMm)
    lid.position.set((lidMm[0] - x) / 1000, (lidMm[2] - z) / 1000, (y - lidMm[1]) / 1000)
  }
  return { duration: plan.duration, sample, reset: () => sample(0) }
}
