import { AnimationClip, InterpolateLinear, Vector3, type Group } from 'three'
import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import type { Devices } from '../runtime/devices.ts'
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
  const sample = (ms: number, rpm: number, child?: Group) => {
    const phase = Math.max(0, turns + ((ms - since) * speed) / 60000)
    if (speed !== rpm) {
      // Carry the current angular phase through a speed change.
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
    if (!load) return
    // The latch already descends from the platform. The installed load is
    // its sibling in module coordinates, rotated by half a turn in column 3.
    offset.copy(platform.position).sub(rest)
    for (let p = platform.parent; p && p !== group; p = p.parent)
      offset.multiply(p.scale).applyQuaternion(p.quaternion)
    load.position.copy(seat).add(offset)
  }
  return { group, sample, reset }
}

/** Presentation clock in ms. Stop, reduced motion and removal all return to rest. */
export function createShakerOrbit({ installed }: Machine) {
  const active = new Map<string, ReturnType<typeof bindOrbit>>()
  function sample(devices: Devices, ms: number, reduced: boolean): boolean {
    for (const [id, orbit] of active) {
      if (reduced || orbit.group !== installed.get(id)) {
        orbit.reset()
        active.delete(id)
      }
    }
    if (reduced) return false
    for (const [id, group] of installed) {
      if (group.name !== 'shaker') continue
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
      orbit.sample(ms, speed, child && installed.get(child.id))
    }
    return active.size > 0
  }
  return { sample }
}
