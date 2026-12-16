import geometry from '../../../data/visual/carry.json' with { type: 'json' }
import { base, heads, localMm, parentOf } from '../runtime/assembly.ts'
import type { Devices } from '../runtime/devices.ts'
import type { Labware, PointMm } from '../runtime/spatial.ts'
import type { RigPose } from './gantry.ts'
import { jawCenterMm, planGripperTransfer, plus, type TransferFrame } from './gripper.ts'
import { carryShape, intersectsSweep, obstacles, shift, type Box } from './obstacles.ts'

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
  const marks = carryShape(ware.device.part)?.contact
  if (!marks) reject('CannotGripLabware')
  const [x, front, rear, z] = marks
  const centerMm: PointMm = [x, (front + rear) / 2, z]
  // The grip definition selects the nominal height. The two visible faces
  // at that height may be inset from the bounding box (rack, plate or lid).
  const widthMm = Math.round((rear - front) * 10000) / 10000
  return { centerMm, widthMm, source: ware.grip?.source ?? ('bounds' as const) }
}

function supports(slot: string) {
  const result = new Set<string>()
  for (let parent = parentOf(slot); parent; parent = parentOf(parent)) result.add(parent)
  return result
}

// Each leg moves along one line, even at nonuniform speed. Test the exact
// swept interval of each visual envelope before creating a transient hold.
function checkPath(
  devices: Devices,
  from: string,
  to: string,
  fromMm: PointMm,
  plan: ReturnType<typeof planGripperTransfer>,
) {
  const scene = obstacles(devices)
  const moving = (slot: string) => slot === from || slot.startsWith(from + '+')
  const inverse = fromMm.map((v) => -v)
  const payload = scene.filter((o) => moving(o.slot)).map((o) => shift(o.box, inverse))
  const fixed = scene.filter((o) => !moving(o.slot))
  const source = supports(from),
    target = supports(to)
  for (const { phase, hold, startMs, endMs } of plan.stages) {
    const a = plan.at(startMs),
      b = plan.at(endMs)
    // Skip only the intended mating surfaces on the vertical leg at that
    // seat. In particular, the neighbouring column remains an obstacle.
    const seat =
      phase === 'lift' || phase === 'descend' || phase === 'grasp'
        ? source
        : phase === 'lower' || phase === 'release' || phase === 'withdraw'
          ? target
          : undefined
    const sweep = (boxes: Box[], start: PointMm, end: PointMm, moving: string) => {
      for (const o of fixed) {
        if (seat?.has(o.slot)) continue
        if (boxes.some((box) => intersectsSweep(box, start, end, o.box))) {
          reject('CarryObstructed', { phase, moving, slot: o.slot })
        }
      }
    }
    if (hold === 'carried') sweep(payload, a.positionMm, b.positionMm, 'payload')
    for (const sign of [-1, 1]) {
      const pivot = (frame: TransferFrame) =>
        plus(jawCenterMm(frame.pose), [0, (sign * frame.jawWidthMm) / 2, 0])
      sweep(sign < 0 ? geometry.front : geometry.rear, pivot(a), pivot(b), sign < 0 ? 'front' : 'rear')
    }
  }
}

export function planCarry(devices: Devices, id: string, destinationSlot: string, start?: RigPose) {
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
        start,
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
  checkPath(devices, from, to, fromMm, plan)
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
    contactSource: 'mesh' as const,
    nominalCenterMm: ware.grip?.centerMm,
    nominalWidthMm: ware.grip?.widthMm ?? ware.sizeMm?.[1],
    widthMm,
    centerMm: Object.freeze(centerMm),
    localStartMm: Object.freeze(localMm(initial, from)),
    localEndMm: Object.freeze(localMm(next, to)),
    duration: plan.duration,
    end: plan.end,
    stages: plan.stages,
    at,
  })
}
