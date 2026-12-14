import type { HandFrame } from './manualAction.ts'
import type { Vector3 } from 'three'
export type RigPose = { x: number; y: number; left: number; right: number; extension: number }
export type Shot = { target: Vector3; offset: Vector3 }
export type Motion = {
  duration: number
  sample: (elapsedMs: number) => void
  hands?: (elapsedMs: number) => HandFrame | undefined
  view?: (elapsedMs: number) => Shot | undefined
  dispose?: () => void
}
