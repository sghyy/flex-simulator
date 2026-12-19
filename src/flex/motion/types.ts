import type { Branches, Placement } from '../runtime/instances.ts'
import type { Mount, PlacementContext } from '../runtime/placement.ts'
import type { RigPose } from './gantry.ts'
import type { Point } from './gripper.ts'
import type { CarryPreview } from './carryDifference.ts'
import type { Side, TipGroup } from './tips.ts'
import type { Inventory } from './tipInventory.ts'

/** Read-only spatial data needed to generate clips. No file, timeline,
 * rendering or UI state is required. Points and offsets are in Flex mm. */
export type MotionLayout = PlacementContext & Readonly<{
  pipettes: ReadonlyMap<string,string>
  initial: Branches
  top: number
}>

export type Arrival = Readonly<{id:string; mount:Mount; offsetId?:string; stored:boolean}>
export type Transfer = Readonly<{
  id:string
  mount:Mount
  offsetId?:string
  via:'gripper'|'manual'
  pickUpMm?:Point
  dropMm?:Point
}>
export type Target = Readonly<{
  speed?:number
  pipetteId?:string
  labwareId?:string
  wellName?:string
  forceDirect?:boolean
  minimumZHeight?:number
}>
export type WellTarget = Target & {labwareId:string;wellName:string;pipetteId:string}
export type RelativeOffset = Readonly<{axis:string;distance:number}>

export type Handoff = {id:string;from:Placement;to:Placement;opacity:number;lift:number}

export type ScenePose = Inventory & {
  handoff?:Handoff
  carryPreview?: CarryPreview
  pose: RigPose
  jawWidthMm: number
  objects: Branches
  readers: ReadonlyMap<string,Point>
  tips: Partial<Record<Side,TipGroup>>
  /** The recorded tool reference is independent of the scene inventory. */
  tipReference: Partial<Record<Side,number>>
  ejector: Record<Side,number>
}
