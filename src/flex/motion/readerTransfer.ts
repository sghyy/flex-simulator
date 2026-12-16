import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import lid from '../../../data/kinematics/reader-lid.json' with { type: 'json' }
import hw from '../data/hardware.ts'
import type { RigPose } from './gantry.ts'
import { plus, minus, planGripperTransfer, type Point, type TransferFrame } from './gripper.ts'

export type ReaderTransferFrame = Omit<TransferFrame, 'positionMm'> &
  Readonly<{
    parent: 'seat' | 'extension' | 'dock'
    lidMm: Point
  }>
export type ReaderTransferPlan = ReturnType<typeof planReaderTransfer>

const {
  GRIPPER_PICKUP_CENTER_ANCHOR: pickup,
  GRIPPER_DROP_CENTER_ANCHOR: drop,
  GRIPPER_FRONT_CONTACT_ANCHOR: front,
  GRIPPER_REAR_CONTACT_ANCHOR: rear,
} = lid.markers
const widthMm = Math.hypot(...minus(rear, front))
// 10.1.0 absorbance_reader/common.py LID_Z_CLEARANCE and motion_planning/waypoints.py.
const carryZ = -(16 + 40)

export function planReaderTransfer(
  slot: string,
  opening: boolean,
  initialJawWidthMm: number,
  hasHead: boolean,
  start?: RigPose,
) {
  if (!hw.fixtures.reader.slots.includes(slot)) throw new RangeError('Invalid reader slot')
  if (typeof opening !== 'boolean' || typeof hasHead !== 'boolean')
    throw new TypeError('Invalid reader configuration')
  const origin = hw.mounts[slot as keyof typeof hw.mounts]
  const seat = plus(origin, anchors.parts.reader.anchors.labwareSeat)
  const dock = plus(origin, anchors.parts.reader.anchors.lidDock)
  const motion = planGripperTransfer({
    start,
    source: opening ? seat : dock,
    destination: opening ? dock : seat,
    pickup,
    drop,
    widthMm,
    initialJawWidthMm,
    hasHead,
    travelZ: carryZ,
  })
  function at(ms: number): ReaderTransferFrame {
    const { positionMm, ...frame } = motion.at(ms)
    const parent =
      frame.hold === 'carried' ? 'extension' : (frame.hold === 'source') === opening ? 'seat' : 'dock'
    return { ...frame, parent, lidMm: positionMm }
  }
  const { duration, end, stages } = motion
  return Object.freeze({ slot, opening, duration, end, stages, at })
}
