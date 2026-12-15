import { base, heads, localMm } from '../runtime/assembly.ts'
import type { Devices } from '../runtime/devices.ts'
import type { Labware, PointMm } from '../runtime/spatial.ts'
import { planGripperTransfer, plus, type TransferFrame } from './gripper.ts'

export type CarryPlan = ReturnType<typeof planCarry>
export type CarryFrame = TransferFrame & Readonly<{ parentId: string; held: boolean }>

function reject(name: string, cause?: unknown): never {
  const error = new Error(name, { cause })
  error.name = name
  throw error
}

function checkSupport(devices: Devices, slot: string) {
  const item = devices.at(base(slot))
  if (item?.part === 'reader' && item.state.is_lid_on) reject('ReaderLidClosed')
  if (item?.part === 'cycler' && item.state.lid_position !== 'open') reject('ThermocyclerLidClosed')
  if (item?.part === 'shaker' && (item.state.labware_latch_status !== 'open' || item.state.shakeSpeedRpm)) {
    reject('HeaterShakerNotOpen')
  }
}

function contact(ware: Labware) {
  if (ware.grip) {
    // lid.glb shares the rack origin. Its shell begins inboard of the lower rack.
    if (ware.device.part === 'lid')
      return {
        ...ware.grip,
        centerMm: plus(ware.grip.centerMm, [3.375, 3.5, 0]),
      }
    return ware.grip
  }
  if (!ware.sizeMm) reject('CannotGripLabware')
  // Bounds-only previews are explicitly marked. A nominal midpoint is not
  // a registered grip mark, and must not be reported as a measured anchor.
  const [length, width, height] = ware.sizeMm
  const centerMm: PointMm = [length / 2, width / 2, height / 2]
  return { centerMm, widthMm: width, source: 'bounds' as const }
}

export function planCarry(devices: Devices, id: string, destinationSlot: string) {
  const device = devices.byId(id)
  const ware = device && devices.spatial.labware(device)
  if (!ware) reject('LabwareNotLoadedError')
  const gripper = devices.at('extension')
  if (!gripper || gripper.part !== 'grip') reject('GripperNotAttached')
  if (typeof destinationSlot !== 'string') reject('InvalidDestination')
  const gripId = gripper.id
  const initial = devices.assembly
  const from = ware.mount
  const to = destinationSlot
  checkSupport(devices, from)
  checkSupport(devices, to)
  const transfer = (() => {
    try {
      return devices.spatial.transfer(ware, to)
    } catch (error) {
      reject('InvalidDestination', error)
    }
  })()
  const { next, fromMm, toMm, sourceParentId, targetParentId } = transfer
  const { centerMm, widthMm, source } = contact(ware)
  const plan = (() => {
    try {
      return planGripperTransfer({
        source: fromMm,
        destination: toMm,
        pickup: centerMm,
        widthMm,
        initialJawWidthMm: gripper.state.jawWidthMm!,
        hasHead: heads.includes(initial.left?.part ?? ''),
      })
    } catch (error) {
      reject('CannotGripLabware', error)
    }
  })()
  function at(ms: number): CarryFrame {
    const frame = plan.at(ms)
    const held = frame.hold === 'carried'
    const parentId = held ? gripId : frame.hold === 'source' ? sourceParentId : targetParentId
    return { ...frame, parentId, held }
  }
  return Object.freeze({
    id,
    from,
    to,
    fromMm,
    toMm,
    next,
    gripId,
    source,
    widthMm,
    centerMm: Object.freeze(centerMm),
    localStartMm: Object.freeze(localMm(initial, from)),
    localEndMm: Object.freeze(localMm(next, to)),
    duration: plan.duration,
    stages: plan.stages,
    at,
  })
}
