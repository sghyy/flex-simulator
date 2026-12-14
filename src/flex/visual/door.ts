import * as T from 'three'

// The split R6.21 model flattens both hinge groups at an intermediate frame.
// Their original origins survive on these leaves. The upper *middle* leaf
// has its own 4.104 mm offset and cannot serve as the roof pivot.
export function doorHinges(device: T.Group) {
  const roof = device.getObjectByName('R12_ROOF_HINGE_MOVING_LEAVES')
  const joint = device.getObjectByName('R12_MIDDLE_HINGE_LOWER_LEAVES')
  if (!roof || !joint || roof.parent !== joint.parent) throw new Error('主机缺少舱门铰链，请检查模型版本。')
  const rest = joint.position
    .clone()
    .sub(roof.position)
    .applyQuaternion(roof.quaternion.clone().normalize().invert())
    .add(roof.position)
  return { roof, joint, rest }
}

// Paired local X tracks from the supplied R12_Front_Door_Open clip.
// R12_Front_Door_Close uses the same keys in reverse. Interpolating the
// flattened panel poses would swing the lower leaf THROUGH the enclosure.
const tracks = [
  [0, 0, 0],
  [0.15, -5, -12],
  [0.34, -20, -39],
  [0.5, -38, -71],
  [0.7, -58, -105],
  [0.86, -75, -124],
  [1, -84, -135],
] as const

export function doorPoses(device: T.Group) {
  const { roof, joint, rest } = doorHinges(device)
  const plunger = device.getObjectByName('FLEX_INTERLOCK_PLUNGER')
  const bush = device.getObjectByName('FLEX_INTERLOCK_BUSH')
  if (!plunger || !bush) throw new Error('主机缺少舱门定位件，请检查模型版本。')
  const extended = plunger.position.clone()

  // R12_Front_Door_Open and _Close agree at both ends. The lower track is
  // local to the upper one. The closed frame has both rotations at identity.
  const x = new T.Vector3(1, 0, 0)
  const upper = new T.Quaternion()
  const lower = new T.Quaternion()
  // Keep an immutable pivot. The roof leaf is itself in the array we move.
  const roofOrigin = roof.position.clone()
  const raised = new T.Vector3()
  const leaves = roof
    .parent!.children.filter(
      (o) => o.quaternion.equals(roof.quaternion) || o.quaternion.equals(joint.quaternion),
    )
    .map((o) => {
      const top = o.quaternion.equals(roof.quaternion)
      const rotation = top ? upper : lower
      const local = o.position
        .clone()
        .sub(top ? roof.position : joint.position)
        .applyQuaternion(o.quaternion.clone().normalize().invert())
      return { o, local, pivot: top ? roofOrigin : raised, rotation }
    })
  return (open: boolean | number) => {
    const t = T.MathUtils.clamp(Number(open), 0, 1)
    let i = 1
    while (t > tracks[i][0]) i++
    const a = tracks[i - 1],
      b = tracks[i]
    const u = (t - a[0]) / (b[0] - a[0])
    const top = T.MathUtils.lerp(a[1], b[1], u)
    const fold = T.MathUtils.lerp(a[2], b[2], u)
    upper.setFromAxisAngle(x, T.MathUtils.degToRad(top))
    lower.setFromAxisAngle(x, T.MathUtils.degToRad(top + fold))
    raised.copy(rest).sub(roofOrigin).applyQuaternion(upper).add(roofOrigin)
    for (const { o, local, pivot, rotation } of leaves) {
      o.position.copy(local).applyQuaternion(rotation).add(pivot)
      o.quaternion.copy(rotation)
    }
    plunger.position.lerpVectors(bush.position, extended, Math.min(1, t / 0.003))
    device.updateMatrixWorld(true)
  }
}
