import { AnimationClip, InterpolateLinear, MathUtils, Vector3, type Group, type Object3D } from 'three'
import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import registration from '../../../data/visual/registration.json' with { type: 'json' }

type Joint = 'lid' | 'latch' | 'jaws'
type Project = (value: number) => void
const projections = new WeakMap<Group, { joint: Joint; apply: Project }>()

function required(group: Object3D, name: string) {
  const node = group.getObjectByName(name)
  if (!node) throw new Error(`Missing ${name} in ${group.name}`)
  return node
}

// These GLBs use absolute translation and quaternion tracks. Sample the opening
// track both ways so a seek, cancellation or reversal never depends on prior frames.
function trackPose(model: Object3D, name: string): Project {
  const clip = AnimationClip.findByName(model.animations, name)
  if (!clip?.tracks.length) throw new Error(`Missing motion clip ${name}`)
  const samples = clip.tracks.map((track) => {
    const [node, field] = track.name.split('.')
    if (track.getInterpolation() !== InterpolateLinear || (field !== 'position' && field !== 'quaternion'))
      throw new Error(`Unsupported track ${track.name} on ${name}`)
    const target = required(model, node)[field]
    // QuaternionKeyframeTrack supplies its own spherical interpolant here.
    const curve = track.InterpolantFactoryMethodLinear()
    return (time: number) => target.fromArray(curve.evaluate(time))
  })
  return (phase) => {
    const time = MathUtils.clamp(phase, 0, 1) * clip.duration
    for (const sample of samples) sample(time)
  }
}

function readerTransfer(group: Group): Project {
  const lid = required(group, registration.reader.lid)
  const local = ([x, y, z]: number[]) => new Vector3(x / 1000, z / 1000, -y / 1000)
  const seat = local(anchors.parts.reader.anchors.labwareSeat)
  const dock = local(anchors.parts.reader.anchors.lidDock)
  return (phase) => {
    // Match the 50 mm visual clearance of the installation preview. Both
    // positions are module-local, so moving the assembly never moves the dock.
    const lift = MathUtils.smoothstep(phase, 0, 0.25) - MathUtils.smoothstep(phase, 0.75, 1)
    lid.position.lerpVectors(seat, dock, MathUtils.smoothstep(phase, 0.25, 0.75))
    lid.position.y += 0.05 * lift
  }
}

function bind(group: Group, joint: Joint): Project {
  const { cycler, shaker, grip } = anchors.parts
  if (group.name === 'cycler' && joint === 'lid')
    return trackPose(required(group, 'mod-cycler'), cycler.joints.lid.clips[0])
  if (group.name === 'shaker' && joint === 'latch')
    return trackPose(required(group, 'mod-shaker'), shaker.joints.latch.clips[0])
  if (group.name === 'reader' && joint === 'lid') return readerTransfer(group)
  if (group.name === 'grip' && joint === 'jaws') {
    const front = required(group, 'jawLeft')
    const rear = required(group, 'jawRight')
    const center = -(grip.anchors.jawCenter[1] + registration.grip.jawCenterCorrectionMm[1]) / 1000
    const [min, max] = grip.joints.jaws.rangeMm
    return (width) => {
      const half = MathUtils.clamp(width, min, max) / 2000
      front.position.z = center + half
      rear.position.z = center - half
    }
  }
  throw new Error(`Unknown joint ${joint} on ${group.name}`)
}

/** Project an absolute opening (0–1) or full jaw spacing in mm onto one installed instance. */
export function projectJoint(group: Group, joint: Joint, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError('Joint value must be finite')
  let projection = projections.get(group)
  if (projection?.joint !== joint) {
    projection = { joint, apply: bind(group, joint) }
    projections.set(group, projection)
  }
  projection.apply(value)
}
