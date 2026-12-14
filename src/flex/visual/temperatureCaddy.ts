import * as T from 'three'

// The two exported tubes have a round 5.8 mm section. Offset the shell
// inwards by 0.5 mm along its normals to keep both bend radii and feet in
// place. Never change the loader's shared GLB geometry or resize per frame.
const tubes = new WeakMap<T.BufferGeometry, T.BufferGeometry>()
function liftingBar(original: T.BufferGeometry) {
  const cached = tubes.get(original)
  if (cached) return cached
  const tube = original.clone()
  const position = tube.getAttribute('position')
  const normal = tube.getAttribute('normal')
  const p = new T.Vector3()
  const n = new T.Vector3()
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i)
    n.fromBufferAttribute(normal, i)
    // The two flat end caps have axial normals. Shrink about the centres
    // of the feet (81 mm apart) instead of displacing those faces upwards.
    if (n.y < -0.999 && p.y < 0) {
      const z = Math.sign(p.z) * 0.0405
      p.x *= 4.8 / 5.8
      p.z = z + (p.z - z) * (4.8 / 5.8)
    } else {
      p.addScaledVector(n, -0.0005)
    }
    position.setXYZ(i, p.x, p.y, p.z)
  }
  tube.computeBoundingBox()
  tube.computeBoundingSphere()
  tubes.set(original, tube)
  return tube
}

// Static fit for this particular carrier/deck asset pair, used by both the
// installed model and the motion preview. Values are GLB clearances, not
// dimensions measured on the real hardware.
export function fitTemperatureCaddy(model: T.Group) {
  const caddy = model.getObjectByName('TEMPERATURE_CADDY')!
  const get = (name: string) => caddy.getObjectByName('CADDY_' + name)!
  // 7 mm from each screw axis. The original outboard bar was only 1.7 mm
  // away. Move the bases with the bar so the mounting feet remain rigid.
  for (const [side, x] of [
    ['OUTBOARD', -0.09],
    ['INBOARD', 0.1335],
  ] as const) {
    const bar = get(side + '_LIFT_HANDLE_MESH') as T.Mesh
    bar.position.x = x
    bar.geometry = liftingBar(bar.geometry)
    for (const id of ['01', '02']) {
      const foot = get(side + '_HANDLE_SEAT_' + id + '_MESH')
      foot.position.x = x
      foot.scale.x *= 4.8 / 5.8
      foot.scale.z *= 4.8 / 5.8
    }
  }

  // The lower tray spans 98.2 mm across a ~96.3 mm opening. Keep the top
  // frame, screw axes and module unchanged. Narrow only the lower flanges
  // and move their supports inboard to clear the fore and aft deck rails.
  get('BASE_TRAY_MESH').scale.z *= 0.972
  for (const key of ['SIDE_CLAMP_MESH', 'SIDE_CLAMP_SCREW_MESH']) {
    const clamp = get(key)
    clamp.position.z = (clamp.position.z + 0.043) * 0.95 - 0.043
    clamp.scale.z *= 0.95
  }
  for (const id of ['01', '02', '03', '04']) {
    const post = get('POST_' + id + '_MESH')
    const foot = get('POST_FOOT_' + id + '_MESH')
    const offset = post.position.z < -0.043 ? 0.0007 : -0.0007
    post.position.z += offset
    foot.position.z += offset
    foot.scale.x *= 0.82
    foot.scale.z *= 0.82
  }
  // The left side panel protrudes into the last fraction of a millimetre
  // of the exhaust. Keep the flange origin and shorten the reach by 1.68 mm.
  caddy.getObjectByName('EXHAUST_DUCT')!.scale.x *= 0.987
}
