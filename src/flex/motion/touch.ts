import type { Point } from './gripper.ts'
import type { Side } from './tips.ts'

/** Visual reconstruction of the intermediate points omitted by the analysis.
 * Opentrons 10.1.0 state/{_move_types,labware,modules}.py. All distances are
 * millimetres in the file's coordinate frame. The centre already has offsets. */
export function touchPath(
  center:Point, definition:Record<string,any>, name:string, side:Side,
  slot:string|undefined, modules:Iterable<string>, radius=1, inset=0,
):Point[] {
  const well=definition.wells?.[name]
  if(!well)return []
  const rx=(well.diameter??well.xDimension)*radius/2-inset
  const ry=(well.diameter??well.yDimension)*radius/2-inset
  if(!Number.isFinite(rx)||!Number.isFinite(ry))return []
  const [x,y,z]=center
  const order:string[][]=definition.ordering??[]
  const column=Number(slot?.[1])
  const neighbor=column+(side==='right'?-1:1)
  const adjacent=!!slot && neighbor>=1 && neighbor<=3 &&
    Array.from(modules).some(loc=>loc.slice(0,2)===slot[0]+neighbor)
  const leftOnly=side==='right' && order[0]?.includes(name) && (adjacent||column===3)
  const rightOnly=side==='left' && order.at(-1)?.includes(name) && adjacent
  const points:Point[]=[]
  if(!leftOnly)points.push([x+rx,y,z])
  if(!rightOnly)points.push([x-rx,y,z])
  points.push(center,[x,y+ry,z],[x,y-ry,z],center)
  return points
}
