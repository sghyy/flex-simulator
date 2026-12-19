import type { Side } from '../motion/tips.ts'
import type { Difference } from '../timeline/clip.ts'

/** Presentation state only. Volume is in µL. The simulation clock owns all times. */
export type Mixture = {
  volume:number
  components:Readonly<Record<string,number>>
  color:string
  estimated:boolean
}
export type FluidLayer =
  | (Mixture & {kind:'liquid'})
  | {kind:'air'|'shortage';volume:number}

export type LiquidFrame = {
  wells:ReadonlyMap<string, ReadonlyMap<string,Mixture>> // analysis labware ID → well name
  tips:Partial<Record<Side,ReadonlyMap<string,readonly FluidLayer[]>>> // mouth name, top to opening
}
export type LiquidChange = {
  labwareId?:string
  side?:Side
  wells:readonly string[]
  mouths:readonly string[]
  differences:readonly Difference[]
}
export type LiquidTrack = {
  definitions?:ReadonlyMap<string,{id:string;name:string;description:string;color:string}>
  sample(index:number,progress:number):LiquidFrame
  change(index:number):LiquidChange|undefined
}
export type LiquidSample = LiquidFrame & {
  active?:LiquidChange
  differences:readonly Difference[]
}
