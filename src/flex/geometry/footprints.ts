import type { PointMm } from './shape.ts'

type Footprint = {
  backLeft: { x: number; y: number }
  frontRight: { x: number; y: number }
  z: number
  springDirectionalForce?: string | null
}

// Opentrons 10.1.0 state/labware_origin_math/stackup_origin_to_labware_origin.py
// _parent_deck_item_to_child_labware_feature_offset. Both feature positions
// are local to their respective meshes. Never infer the seat from the shell.
export function footprintOffset(parent: Footprint, child: Footprint): PointMm {
  const spring=parent.springDirectionalForce ?? child.springDirectionalForce
  if ((spring && spring!=='backLeftBottom') ||
      (child.springDirectionalForce && child.springDirectionalForce!==spring))
    throw Error('Unsupported footprint reference')
  const anchor=(f:Footprint,axis:'x'|'y')=>spring ? f.backLeft?.[axis] :
    (f.backLeft?.[axis]+f.frontRight?.[axis])/2
  const delta:PointMm=[
    anchor(parent,'x')-anchor(child,'x'),
    anchor(parent,'y')-anchor(child,'y'),
    parent.z-child.z,
  ]
  if (!delta.every(Number.isFinite)) throw Error('Missing footprint dimensions')
  return delta
}

export function mountFace(x:number,y:number, springDirectionalForce?:string) {
  return {backLeft:{x:0,y},frontRight:{x,y:0},z:0,springDirectionalForce}
}
