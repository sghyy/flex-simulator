import { MathUtils, type Group } from 'three'

// One-time registration of the lower tray against the Flex deck GLB.
// Its 99.6 mm span exceeds the 96.3 mm opening. Keep the top flange,
// fasteners, handle and all module interfaces at their original positions.
// Work on cloned nodes only, without changing the shared mesh buffers.
export function fitShakerCaddy(model: Group) {
  const caddy = model.getObjectByName('CADDY')!
  caddy.getObjectByName('CADDY_LOWER_TRAY_MESH')!.scale.z *= 0.956
  for (const id of ['01', '02', '03', '04']) {
    const foot = caddy.getObjectByName('CADDY_STANDOFF_FOOT_' + id + '_MESH')!
    foot.scale.x *= 0.84
    foot.scale.z *= 0.84
  }
}

const smooth = MathUtils.smoothstep

// No projecting exhaust on this carrier. The tray lip reaches 138.65 mm,
// but the opening narrows to 136 mm at the inner screw boss. Tip that
// edge in first, then level the entire carrier about its inboard edge.
// Positive local X is inboard on either side after the column rotation.
export function shakerPose(time: number) {
  const seat = time - 4
  const tip = MathUtils.degToRad(7) * smooth(seat, 0, 0.28) * (1 - smooth(seat, 0.69, 1))
  const hover = 110 + 28 * (1 - smooth(time, 2, 2.94))
  const pivot = 145.25
  return {
    angle: -tip,
    offset: pivot * (1 - Math.cos(tip)),
    elevation: hover * (1 - smooth(seat, 0.05, 0.88)) + pivot * Math.sin(tip),
  }
}
