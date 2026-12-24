import { sampleAt } from '../timeline/clip.ts'
import { timing, jointMotion } from './controls.ts'
export type Key = { at: number }
type Joint = Key & { motion: ReturnType<typeof jointMotion> }
export type Orbit = Key & { turns: number; rpm: number; stop?: number }
type Identification = Key & { color: string }
type Shuttle = Key & { duration: number; reverse: boolean; instance: string }
export type StoredUnit = { root:string; members:string[]; pitch:number }
export type ModuleKey = Key & {
  inventory?: readonly StoredUnit[]
  overlap?: number
  transferPitch?: number
  joint?: Joint
  orbit?: Orbit
  identify?: Identification
  shuttle?: Shuttle
  targetTemperature?: number | null
  lidTarget?: number | null
  ventOpen?: boolean
  pump?: 'power' | 'pressure' | 'profile' | 'off'
  count?: number
  readerOpen?: boolean
}
export type Status = 'idle' | 'off' | 'updating' | 'success' | 'paused' | 'recovery'
export type Note = Key & { end: number; zh: string; en: string }
export const spinDelay = timing.spin
export const shuttleMs = timing.shuttle // R10 Shuttle_transfer duration, GLB presentation time.
const progress = (ms: number, at: number, duration: number) =>
  ms >= at + duration ? 1 : Math.max(0, (ms - at) / duration)

export function latest<T extends Key>(keys: readonly T[], ms: number): T | undefined {
  let lo = 0, hi = keys.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (keys[mid].at <= ms) lo = mid + 1
    else hi = mid
  }
  return keys[lo - 1]
}

// Phase belongs to the recording. Rendering twice, seeking backwards or changing
// playback speed must never change the position at one particular timestamp.
export function orbitAt(key: Orbit | undefined, ms: number) {
  if (!key || !key.rpm) return { rpm: 0, turns: 0, settle: 0 }
  const elapsed = ms - key.at
  const settle = key.stop ? progress(ms, key.at, key.stop) : 0
  if (settle >= 1) return { rpm: 0, turns: 0, settle: 0 }
  return { rpm: key.rpm, turns: key.turns + elapsed * key.rpm / 60000, settle }
}

export function pose(key: ModuleKey, ms: number) {
  const { joint, shuttle, orbit, ...state } = key
  const u = shuttle && progress(ms, shuttle.at, shuttle.duration)
  return {
    ...state,
    opening: joint ? sampleAt(joint.motion,ms,joint.at) : 0,
    latchKnown: !!joint,
    shuttle: u === undefined ? 0 : shuttle?.reverse ? 1 - u : u,
    carrier: u !== undefined && u < 1 ? shuttle?.instance : undefined,
    ...orbitAt(orbit, ms),
  }
}
export type ModulePose = ReturnType<typeof pose>

export const barFrames = new Map<string, Status[]>([
  ['confirm', ['success', 'off', 'success']],
  ['disco', ['paused', 'success', 'recovery', 'paused']],
])
