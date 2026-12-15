import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import registration from '../../../data/visual/registration.json' with { type: 'json' }
import { home, leg, type RigPose } from './gantry.ts'

export type Point = readonly [number, number, number]
type Hold = 'source' | 'carried' | 'destination'
type Phase =
  | 'approach'
  | 'open'
  | 'descend'
  | 'grasp'
  | 'lift'
  | 'carry'
  | 'lower'
  | 'seat'
  | 'release'
  | 'withdraw'
  | 'rest'
  | 'home'
export type TransferStage = Readonly<{ phase: Phase; startMs: number; endMs: number; hold: Hold }>
export type TransferFrame = Readonly<{
  phase: Phase
  pose: RigPose
  jawWidthMm: number
  hold: Hold
  positionMm: Point
}>

export const plus = (a: readonly number[], b: readonly number[]): Point => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
]
export const minus = (a: readonly number[], b: readonly number[]): Point => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
]
const { gantry, carriage, extension } = anchors.mounts
const { grip } = anchors.parts
const gripOrigin = plus(plus(gantry, carriage), extension)
const jawHome = plus(plus(gripOrigin, grip.anchors.jawCenter), registration.grip.jawCenterCorrectionMm)
const [rest, wide] = grip.joints.jaws.rangeMm

// Both directions use the same visual registration of the two R11 paddle centers.
export function jawCenterMm(pose: RigPose): Point {
  return plus(jawHome, [pose.x, pose.y, pose.extension])
}

export function jawPose(center: Point): RigPose {
  const [x, y, extension] = minus(center, jawHome)
  return { ...home, x, y, extension }
}

type Transfer = {
  source: Point
  destination: Point
  pickup: readonly number[]
  drop?: readonly number[]
  widthMm: number
  initialJawWidthMm: number
  hasHead: boolean
  travelZ?: number
}

// Retain the 0.7 preview's doubled leg speed and illustrative jaw transitions.
const legSpeed = 2
const jawMs = 180

/** Deterministic animation plan. Absolute machine XYZ in mm, signed Z from home.
 * Call after the separate home step. No live scene nodes, timers or Three.js. */
export function planGripperTransfer({
  source,
  destination,
  pickup,
  drop = pickup,
  widthMm,
  initialJawWidthMm,
  hasHead,
  travelZ = 0,
}: Transfer) {
  if (![widthMm, initialJawWidthMm].every((v) => Number.isFinite(v) && v >= rest && v <= wide)) {
    throw new RangeError('Transfer outside gripper range')
  }
  const pick = jawPose(plus(source, pickup))
  const place = jawPose(plus(destination, pickup))
  const release = jawPose(plus(destination, drop))
  if (
    ![pick, place, release].every((p) => Object.values(p).every(Number.isFinite) && p.extension < travelZ) ||
    !Number.isFinite(travelZ) ||
    travelZ > 0
  )
    throw new RangeError('Invalid visual carry path')
  const stages: TransferStage[] = []
  const sample: Array<(ms: number) => TransferFrame> = []
  let duration = 0
  let previous = home
  let aperture = initialJawWidthMm
  function stage(phase: Phase, hold: Hold, next: RigPose, nextWidth: number) {
    const move = leg(previous, next, hasHead)
    const fromWidth = aperture
    const startMs = duration
    const length = move ? move.duration / legSpeed : jawMs
    duration += length
    const endMs = duration
    stages.push(Object.freeze({ phase, hold, startMs, endMs }))
    sample.push((ms) => {
      const t = ms >= endMs ? length : ms - startMs
      const u = t / length
      const jawWidthMm = fromWidth + (nextWidth - fromWidth) * u * u * (3 - 2 * u)
      const pose = move ? move.at(t * legSpeed) : next
      const position =
        hold === 'carried' ? minus(jawCenterMm(pose), pickup) : hold === 'source' ? source : destination
      return { phase, pose: { ...pose }, jawWidthMm, hold, positionMm: [...position] }
    })
    previous = next
    aperture = nextWidth
  }

  stage('approach', 'source', { ...pick, extension: 0 }, aperture)
  stage('open', 'source', previous, wide)
  stage('descend', 'source', pick, wide)
  stage('grasp', 'source', previous, widthMm)
  stage('lift', 'carried', { ...pick, extension: travelZ }, widthMm)
  stage('carry', 'carried', { ...place, extension: travelZ }, widthMm)
  stage('lower', 'carried', place, widthMm)
  // Some models have a distinct drop offset after they reach their support.
  if (drop !== pickup) stage('seat', 'destination', release, widthMm)
  stage('release', 'destination', previous, wide)
  stage('withdraw', 'destination', { ...release, extension: 0 }, wide)
  stage('rest', 'destination', previous, rest)
  stage('home', 'destination', home, rest)

  function at(ms: number): TransferFrame {
    if (typeof ms !== 'number' || Number.isNaN(ms)) throw new RangeError('Invalid transfer time')
    const t = Math.min(duration, Math.max(0, ms))
    const index = stages.findIndex((s) => t < s.endMs)
    return sample[index < 0 ? sample.length - 1 : index](t)
  }
  return Object.freeze({ duration, stages: Object.freeze(stages), at })
}
