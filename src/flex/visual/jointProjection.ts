import {
  AnimationClip,
  Box3,
  InterpolateLinear,
  MathUtils,
  Matrix4,
  Mesh,
  Vector3,
  type Group,
  type Object3D,
} from 'three'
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
function requiredClip(model: Object3D, name: string) {
  const clip = AnimationClip.findByName(model.animations, name)
  if (!clip?.tracks.length) throw new Error(`Missing motion clip ${name}`)
  return clip
}

function trackPose(model: Object3D, clip: AnimationClip): Project {
  const samples = clip.tracks.map((track) => {
    const [node, field] = track.name.split('.')
    if (track.getInterpolation() !== InterpolateLinear || (field !== 'position' && field !== 'quaternion'))
      throw new Error(`Unsupported track ${track.name} on ${clip.name}`)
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

function cyclerLid(group: Group, model: Object3D, name: string): Project {
  const clip = requiredClip(model, name)
  const sample = trackPose(model, clip)
  const face = required(model, 'LID_HEATED_FACE_MESH')
  const lift = clip.tracks.find((track) => track.name === face.name + '.position')
  if (!lift || !(face instanceof Mesh)) throw new Error('Missing cycler contact surface')
  // Only the initial compression interval of R10_TC_Lid_Open has a stationary
  // hinge. Derive its travel from the mesh in module space, including GLB scale.
  const release = lift.times[1] / clip.duration
  const relative = new Matrix4()
  const box = new Box3()
  function localMatrix(node: Object3D) {
    relative.identity()
    for (let p: Object3D | null = node; p && p !== group; p = p.parent) {
      if (p.matrixAutoUpdate) p.updateMatrix()
      relative.premultiply(p.matrix)
    }
    return relative
  }
  function bounds(mesh: Mesh) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    return box.copy(mesh.geometry.boundingBox!).applyMatrix4(localMatrix(mesh))
  }
  sample(0)
  const rest = bounds(face).min.y
  sample(release)
  const travel = bounds(face).min.y - rest
  if (!(travel > 0)) throw new Error('Invalid cycler compression interval')
  const pins = ['LID_TRIM_PIN_01_MESH', 'LID_TRIM_PIN_02_MESH'].map((key) => required(model, key))
  return (phase) => {
    // The two supported full-skirt meshes have different top planes.
    // Recheck membership on each approach as the module survives remounts.
    for (const child of group.children) {
      if (child === model) continue
      // The mould keeps its top datum outside the scaled mesh subtree.
      // GLTFLoader removes dots from node names. Material batching must not
      // decide which surface the heated lid rests on.
      const top = child.getObjectByName('boundstop')
      if (!top) continue
      const height = localMatrix(top).elements[13]
      const contact = (height - rest) / travel
      if (contact <= 0 || contact > 1) continue
      // Preserve the start of hinge rotation. Use the same initial interval
      // for the shorter compression travel instead of holding a frozen pose.
      sample(
        phase < release ? MathUtils.lerp(contact * release, release, Math.max(phase, 0) / release) : phase,
      )
      // The trim cylinders straddle the face plane. Neither plate has holes
      // under them. Clear only the overlapping mesh along the hinge's local
      // Y; sampling the GLB first prevents drift on reversal or cancellation.
      for (const pin of pins) {
        if (!(pin instanceof Mesh) || !pin.parent) continue
        const overlap = height - bounds(pin).min.y
        if (overlap <= 0) continue
        const up = localMatrix(pin.parent).elements[5]
        if (up > 0) pin.position.y += overlap / up
      }
      return
    }
    sample(phase)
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
    return cyclerLid(group, required(group, 'mod-cycler'), cycler.joints.lid.clips[0])
  if (group.name === 'shaker' && joint === 'latch') {
    const model = required(group, 'mod-shaker')
    return trackPose(model, requiredClip(model, shaker.joints.latch.clips[0]))
  }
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
