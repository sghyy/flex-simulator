import * as T from 'three'

const chuteFrame = ['LOWER_CUTOUT_CHASSIS_MESH', 'LEFT_CHUTE_GUIDE_WALL_MESH', 'RIGHT_CHUTE_GUIDE_WALL_MESH']

// Use the owning asset and the source node. A multi-primitive glTF node
// becomes a Group, and its individual meshes gain exporter-specific suffixes.
const frames = new Map<string, string[]>([
  ['col1', ['STANDARD_CHASSIS_MESH']],
  ['col2', ['STANDARD_CHASSIS_MESH']],
  ['col3', ['STANDARD_CHASSIS_MESH']],
  ['mod-temperature', ['CADDY_DECK_FRAME_MESH', 'CADDY_BASE_TRAY_MESH']],
  ['mod-shaker', ['CADDY_TOP_FRAME_MESH', 'CADDY_LOWER_TRAY_MESH']],
  ['mod-cycler', ['CADDY_U_FRAME_MESH', 'CADDY_BASE_TRAY_MESH']],
  ['mod-reader', ['CADDY_SPAN_MESH']],
  ['mod-trash', ['TRASH_FRAME_DECK_RING']],
  ['mod-staging', ['FLEX_STAGING_CONTINUOUS_CARRIER']],
  ['mod-tower', [
    'SHUTTLE_ANODIZED_PALLET_MESH',
    'LIFT_PLATEN_MESH',
    'TRACK_LOWER_BEAM_MESH',
    ...[1, 2, 3, 4].map((i) => 'SHUTTLE_CORNER_GUIDE_' + i + '_MESH'),
  ]],
  ['mod-stackPlate', ['LOWER_CUTOUT_CHASSIS_MESH']],
  ['mod-chutePlate', chuteFrame],
  ['mod-stackChutePlate', chuteFrame],
  ['mod-stagingChutePlate', [...chuteFrame, 'RAISED_RIGHT_STAGING_CHASSIS_MESH']],
])

// Run once on each source mesh after its ordinary finish, before AO binding.
// Several module cases, handles and trays share one source material. Only
// split the frame, retaining the original texture references and normal scale.
export function deckFrameFinish() {
  const paints = new WeakMap<T.MeshStandardMaterial, T.MeshStandardMaterial>()
  return (mesh: T.Mesh, asset: string) => {
    const base = mesh.material
    if (!(base instanceof T.MeshStandardMaterial)) return
    const name = asset === 'mod-reader' ? 'R124_HARDWARE_DECK' : 'MAT_FLEX_PAINT_SILVER'
    if (base.name !== name) return
    const nodes = frames.get(asset)
    if (!nodes || !(nodes.includes(mesh.name) || nodes.includes(mesh.parent?.name ?? ''))) return
    let paint = paints.get(base)
    if (!paint) {
      paint = base.clone()
      paint.onBeforeCompile = base.onBeforeCompile
      paint.customProgramCacheKey = base.customProgramCacheKey
      // Midpoint of the two measured finishes under the showroom lights.
      paint.color.set(0xb6bcbe)
      paint.metalness = 0.62
      paint.roughness = 0.38
      if (paint instanceof T.MeshPhysicalMaterial) {
        paint.clearcoat = 0.06
        paint.clearcoatRoughness = 0.36
      }
      paints.set(base, paint)
      paints.set(paint, paint)
    }
    mesh.material = paint
  }
}
