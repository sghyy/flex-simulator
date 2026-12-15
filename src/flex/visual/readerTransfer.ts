import { MathUtils, Vector3, type Group, type Object3D } from 'three'
import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import { createGantry, leg } from './gantry.ts'
import type { RigPose } from './instrumentMotion.ts'
import { projectJoint } from './jointProjection.ts'
import type { buildMachine } from './machine.ts'

type Machine = Pick<ReturnType<typeof buildMachine>, 'root' | 'anchors' | 'installed'>
type Hold = 'source' | 'carried' | 'destination'

function required(group: Object3D, name: string) {
  const obj = group.getObjectByName(name)
  if (!obj) throw new Error(`Missing ${name} in ${group.name}`)
  return obj
}

const world = (obj: Object3D) => obj.getWorldPosition(new Vector3())

/** Start at home. The lid remains a child of the reader during this transient preview. */
export function readerTransfer(machine: Machine, reader: Group, grip: Group, opening: boolean) {
  const installed = [...machine.installed.values()]
  if (
    !installed.includes(grip) ||
    !installed.includes(reader) ||
    grip.name !== 'grip' ||
    reader.name !== 'reader'
  )
    throw new Error('Reader transfer requires a mounted Flex gripper and reader')
  const head = installed.some((n) => n.name === 'head200' || n.name === 'head1000')
  const rig = createGantry(machine)
  const front = required(grip, 'jawLeft')
  const back = required(grip, 'jawRight')
  const midpoint = () => world(front).lerp(world(back), 0.5)
  const lid = required(reader, 'mod-readerLid')
  const frame = lid.parent!
  const seat = world(required(reader, 'READER_LID_SEATED_ORIGIN_ANCHOR'))
  const dock = world(required(reader, 'LID_DOCK_ORIGIN_ANCHOR'))
  const start = opening ? seat : dock
  const end = opening ? dock : seat
  const sourcePhase = opening ? 0 : 1
  const anchor = (name: string) => frame.worldToLocal(world(required(lid, name))).sub(lid.position)
  const pickup = anchor('GRIPPER_PICKUP_CENTER_ANCHOR')
  const drop = anchor('GRIPPER_DROP_CENTER_ANCHOR')
  // R03's front/rear marks estimate visible shell edges, not a calibrated grip force or width.
  const span = anchor('GRIPPER_FRONT_CONTACT_ANCHOR').distanceTo(anchor('GRIPPER_REAR_CONTACT_ANCHOR')) * 1000
  const [rest, wide] = anchors.parts.grip.joints.jaws.rangeMm
  if (span < rest || span > wide) throw new Error('Reader lid outside gripper range')
  function target(position: Vector3, offset: Vector3) {
    const local = frame.worldToLocal(position.clone()).add(offset)
    return rig.align('extension', midpoint(), frame.localToWorld(local))
  }
  const home = rig.read()
  const pick = target(start, pickup)
  const place = target(end, pickup)
  const release = target(end, drop)
  // 10.1.0 absorbance_reader/common.py and motion_planning/waypoints.py:
  // LID_Z_CLEARANCE (16 + 40 mm) is subtracted from gripper home height.
  const carryZ = -56
  const stages: { end: number; run: (ms: number) => void }[] = []
  let pose = home
  // A previous jaw command may have left the gripper open. Keep that
  // spacing on approach and restore it on cancellation.
  let width = Math.abs(front.position.z - back.position.z) * 1000
  let duration = 0
  function step(next: RigPose, nextWidth: number, hold: Hold) {
    const segment = leg(pose, next, head)
    // Visual pacing matches probeScan. Jaw dwell is illustrative.
    const startMs = duration
    const length = segment ? segment.duration / 2 : 180
    const prevWidth = width
    duration += length
    stages.push({
      end: duration,
      run(ms) {
        const t = ms - startMs
        rig.apply(segment ? segment.at(t * 2) : next)
        projectJoint(grip, 'jaws', MathUtils.lerp(prevWidth, nextWidth, MathUtils.smoothstep(t, 0, length)))
        if (hold === 'carried') lid.position.copy(frame.worldToLocal(midpoint())).sub(pickup)
        else projectJoint(reader, 'lid', hold === 'source' ? sourcePhase : 1 - sourcePhase)
      },
    })
    pose = next
    width = nextWidth
  }

  step({ ...pick, extension: 0 }, width, 'source')
  step(pose, wide, 'source')
  step(pick, wide, 'source')
  step(pose, span, 'source')
  step({ ...pick, extension: carryZ }, span, 'carried')
  step({ ...place, extension: carryZ }, span, 'carried')
  step(place, span, 'carried')
  // Seat the lid before the last small drop offset, keeping the shell on its support.
  step(release, span, 'destination')
  step(pose, wide, 'destination')
  step({ ...release, extension: 0 }, wide, 'destination')
  step(pose, rest, 'destination')
  step(home, rest, 'destination')

  function sample(ms: number) {
    const t = MathUtils.clamp(ms, 0, duration)
    const stage = stages.find((s) => t <= s.end)
    if (!stage) throw new RangeError('Invalid reader transfer time')
    stage.run(t)
  }
  return { duration, sample, reset: () => sample(0) }
}
