// Resolve asset-local surfaces, never scene traversal offsets. Unlisted parts
// (including deck columns, consumables and the 96-channel head) pass through.
// Center, width and height in mm, in each support's local coordinate system.
// The glazing plane is the outer face of FRONT_DOOR_CLEAR_PC_LOWER, including
// when the door was already open before a finish was chosen.
export const printAnchors = {
  windowLeft: ['pane', -319, -441, 1.757, 108, 57],
  windowRight: ['pane', 318, -447, 1.757, 105, 33],
  baseLeft: ['base', -84, -115, 84.65, 122, 30],
  baseRight: ['base', 467, -115, 84.65, 300, 26],
} as const

export const plates = {
  single50: [1, 50],
  single1000: [1, 1000],
  eight50: [8, 50],
  eight1000: [8, 1000],
} as const
export type Pipette = keyof typeof plates
const black = 'MAT_FLEX_PAINT_BLACK',
  silver = 'MAT_FLEX_PAINT_SILVER'
export function binding(asset: string, parent: string, node: string, material: string) {
  if (asset === 'device') {
    if (parent === 'FLEX_BODY_MESH') {
      if (material === black + '.001') return 'frame'
      if (material === silver) return 'shell'
      if (material === 'MAT_FLEX_ENCLOSURE_INK_R10') return 'ink'
      if (material === black || material === silver + '.001') return 'housing'
      if (material.startsWith('FLEX_REAR_FINE_BLACK_PAINT')) return 'cabin'
    }
    if (
      node === 'FLEX_DECK_TOP_SURROUND' ||
      node === 'FLEX_DECK_FRONT_RETURN' ||
      /^FLEX_DECK_SIDE_RETURN_(LEFT|RIGHT)$/.test(node)
    )
      return 'worktop'
    if (node === 'FLEX_FRONT_LOWER_FASCIA') return 'fascia'
    if (node.startsWith('FLEX_FRONT_FIXTURE_')) return 'housing'
    if (node === 'FLEX_REAR_SERVICE_COVER') return 'cabin'
    if (/^FLEX_CABIN_REAR_(LEFT|RIGHT)_(SERVICE_FLAP|UPPER_FOLDED_CLIP)$/.test(parent)) {
      if (material.startsWith('Photoref - fastener')) return 'fastener'
      if (!material.startsWith('Photoref')) return 'cabin'
    }
    if (parent === 'R126_FRONT_PANE_EDGE_STRAPS') return material === black ? 'housing' : 'screw'
    if (
      /^HMI_(MOUNTING_FLANGE|REAR_CASE|SILVER_HOUSING|TEXTURED_BLACK_BEZEL)$/.test(node) ||
      node.startsWith('R12_SIDE_COVER_')
    )
      return 'screen'
    if (node === 'R12_FRONT_DOOR_PULL') return 'handle'
    if (node === 'R128_STATUS_RECESSED_SOCKET') return 'socket'
  }
  if (asset === 'gantry' && node === 'GANTRY_Y_MESH') return 'gantry'
  if (asset === 'carriage' || asset === 'leftLift' || asset === 'rightLift') {
    if (parent === 'CARRIAGE_X_MESH') {
      if (material === silver + '.001') return 'slide'
      if (material === black) return 'slideEdge'
    }
    if (material === 'R6.1 guide support black coating') return 'support'
    if (
      node === 'R615_FRONT_RIM_RIGHT_GUIDE_INWARD_WALL' ||
      (/^CARRIAGE_X_(LEFT|RIGHT)_MOUNT_MESH$/.test(parent) && material === black + '.001')
    )
      return 'mount'
    if (parent === 'R61_LEFT_MOUNT_TAMPER_FOIL') return 'seal'
  }
  if (Object.hasOwn(plates, asset)) {
    if (parent === 'R2_CORNER_TAMPER_FOIL') return 'seal'
    if (parent === 'R11_NARROW_FIXED_HOUSING') {
      if (material === silver) return 'face'
      if (material === black) return 'housing'
      if (material === 'R11_NARROW_EDGE') return 'edge'
    }
    if (node.includes('FRONT_LEGEND')) return 'plate'
    if (node.startsWith('R3_WHITE_EMBLEM')) return 'emblem'
  }
  if (asset === 'grip' && parent === 'body') {
    if (material === black || material === silver) return 'gripper'
    if (/^R6\.1 gripper (folded tamper foil|foil thin cut edge)$/.test(material)) return 'seal'
  }
  if (['zLift', 'jawLeft', 'jawRight'].includes(asset) && material === silver) return 'jaws'
}
