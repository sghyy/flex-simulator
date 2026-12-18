import { AnimationClip, InterpolateLinear, Vector3, type Group } from 'three'
import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import type { Device, Devices } from '../runtime/devices.ts'
import type { buildMachine } from './machine.ts'

type Machine = Pick<ReturnType<typeof buildMachine>, 'installed'>

function bindOrbit(group: Group, startMs: number) {
  const model = group.getObjectByName('mod-shaker')
  const clipName = anchors.parts.shaker.joints.orbit.clips[0]
  const clip = model && AnimationClip.findByName(model.animations, clipName)
  const track = clip?.tracks.find((t) => t.name === 'SHAKER_PLATFORM.position')
  const platform = model?.getObjectByName('SHAKER_PLATFORM')
  // R10_HS_Orbit contains six turns (32 intervals per turn). The first
  // eases out from centre, the last eases back. Loop only a full-radius turn.
  if (!platform || !track || track.times.length !== 193 || track.getInterpolation() !== InterpolateLinear) {
    throw new Error('Missing or incompatible shaker orbit')
  }
  const curve = track.InterpolantFactoryMethodLinear()
  const ramp = track.times[32]
  const turn = track.times[64] - ramp
  const rest = new Vector3().fromArray(track.values)
  // The last turn of the same GLB contains the authored return to centre.
  // Extract its radial envelope so a stop can begin at *any* angular phase.
  const tail = Array.from({ length: 33 }, (_, i) =>
    new Vector3().fromArray(track.values, (160 + i) * 3).distanceTo(rest),
  )
  if (!tail[0] || tail[32] > 1e-7) throw new Error('Shaker orbit does not return to rest')
  const seat = new Vector3()
  const offset = new Vector3()
  let load: Group | undefined
  let since = startMs
  let speed = 0
  let turns = 0

  function restoreLoad() {
    if (load?.parent === group) load.position.copy(seat)
    load = undefined
  }
  const reset = () => {
    platform.position.copy(rest)
    restoreLoad()
  }
  const follow = () => {
    if (!load || load.parent !== group) return
    // The latch already descends from the platform. The installed load is
    // its sibling in module coordinates, rotated by half a turn in column 3.
    offset.copy(platform.position).sub(rest)
    for (let p = platform.parent; p && p !== group; p = p.parent)
      offset.multiply(p.scale).applyQuaternion(p.quaternion)
    load.position.copy(seat).add(offset)
  }
  const settle = (duration: number) => {
    const start = platform.position.clone()
    const x = start.x - rest.x
    const z = start.z - rest.z
    return {
      sample(ms: number) {
        const u = duration > 0 ? Math.max(0, Math.min(1, ms / duration)) : 1
        const key = Math.min(31, Math.floor(u * 32))
        const radius = (tail[key] + (tail[key + 1] - tail[key]) * (u * 32 - key)) / tail[0]
        const angle = (2 * Math.PI * speed * duration * u) / 60000
        const c = radius * Math.cos(angle)
        const s = radius * Math.sin(angle)
        platform.position.set(rest.x + x * c - z * s, rest.y, rest.z + x * s + z * c)
        follow()
      },
      rollback(elapsed: number) {
        // The free-running orbit must resume at the sampled entry angle.
        since += elapsed
        platform.position.copy(start)
        follow()
      },
    }
  }
  const sample = (ms: number, rpm: number, child?: Group, deviceTurns?: number) => {
    // Use the same phase after GLB replacement, a dropped frame or a
    // reduced-motion interval. Direct clip previews can supply only a time.
    const phase = Math.max(0, deviceTurns ?? turns + ((ms - since) * speed) / 60000)
    if (deviceTurns !== undefined || speed !== rpm) {
      turns = phase
      since = ms
      speed = rpm
    }
    const time = phase < 1 ? phase * ramp : ramp + (phase % 1) * turn
    platform.position.fromArray(curve.evaluate(time))
    if (child !== load) {
      restoreLoad()
      if (child?.parent === group) {
        load = child
        seat.copy(child.position)
      }
    }
    follow()
  }
  return { group, sample, reset, settle }
}

/** Device clock in ms. Stop, reduced motion and removal all return to rest. */
export function createShakerOrbit({ installed }: Machine) {
  const active = new Map<string, ReturnType<typeof bindOrbit>>()
  const stopping = new Map<string, symbol>()
  let clock = 0
  function stop(id: string, duration: number) {
    const start = clock
    const orbit = active.get(id)
    const settling = orbit?.settle(duration)
    const token = Symbol()
    stopping.set(id, token)
    const current = () =>
      stopping.get(id) === token && active.get(id) === orbit && orbit?.group === installed.get(id)
    const release = () => {
      if (stopping.get(id) === token) stopping.delete(id)
    }
    return {
      duration,
      sample(ms: number) {
        if (current()) settling?.sample(ms)
      },
      reset() {
        if (current()) settling?.rollback(clock - start)
        release()
      },
      commit() {
        if (current()) {
          orbit?.reset()
          active.delete(id)
        }
        release()
      },
    }
  }
  function sample(
    devices: Devices,
    ms: number,
    reduced: boolean,
    getTurns?: (device: Device) => number | undefined,
  ): boolean {
    clock = ms
    for (const [id, orbit] of active) {
      if (reduced || orbit.group !== installed.get(id)) {
        orbit.reset()
        active.delete(id)
      }
    }
    if (reduced) return false
    for (const [id, group] of installed) {
      if (group.name !== 'shaker' || stopping.has(id)) continue
      const device = devices.byId(id)
      const speed = device?.state.shakeSpeedRpm
      let orbit = active.get(id)
      if (!device || !speed || speed <= 0 || !Number.isFinite(speed)) {
        orbit?.reset()
        active.delete(id)
        continue
      }
      if (!orbit) {
        orbit = bindOrbit(group, ms)
        active.set(id, orbit)
      }
      const child = devices.at(device.mount + '+')
      orbit.sample(ms, speed, child && installed.get(child.id), getTurns?.(device))
    }
    return active.size > 0
  }
  return { sample, stop }
}
