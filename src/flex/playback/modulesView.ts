import { AnimationClip, InterpolateLinear, Vector3, type Group } from 'three'
import { moduleIndicators } from './moduleIndicators.ts'
import { thermalDisplay } from './thermalDisplay.ts'
import type { Cue } from './cue.ts'
import type { LampMode } from '../visual/lampProjection.ts'
import geometry from '../../../data/kinematics/anchors.json' with { type: 'json' }
import { projectJoint } from '../visual/jointProjection.ts'
import type { ReplayLayout } from './layout.ts'
import type { ModulePose, ModuleTrack } from './modules.ts'
import type { PlaybackMachine } from './viewTypes.ts'

// motion.apply can reparent this object or restore its resting position between
// any two samples. Undo only the last displacement this projection still owns.
function carriedOffset(group: Group) {
  const base = new Vector3(), last = new Vector3()
  let carried: Group | undefined
  function release() {
    if (carried?.parent === group && carried.position.equals(last)) carried.position.copy(base)
    carried = undefined
  }
  function apply(child: Group, delta: Vector3) {
    release()
    carried = child
    base.copy(child.position)
    child.position.copy(last.copy(base).add(delta))
  }
  return { apply, release }
}

function shaker(group: Group, wares: Set<Group>) {
  const model = group.getObjectByName('mod-shaker')
  const platform = model?.getObjectByName('SHAKER_PLATFORM')
  const clip = model && AnimationClip.findByName(model.animations, geometry.parts.shaker.joints.orbit.clips[0])
  const path = clip?.tracks.find(t => t.name === 'SHAKER_PLATFORM.position')
  if (!platform || !path || path.times.length !== 193 || path.getInterpolation() !== InterpolateLinear)
    throw Error('Missing shaker orbit clip')
  const curve = path.InterpolantFactoryMethodLinear()
  const rest = new Vector3().fromArray(path.values)
  const ramp = path.times[32], cycle = path.times[64] - ramp
  const v = new Vector3()
  // Same first revolution and steady loop as shakerOrbit.ts, with a seekable
  // radial envelope from the final revolution of the GLB for stopping.
  const tail = Array.from({length: 33}, (_,i) => v.fromArray(path.values, (160 + i) * 3).distanceTo(rest))
  const payload = carriedOffset(group)
  function apply({ opening, turns, settle, rpm }: ModulePose) {
    projectJoint(group, 'latch', opening)
    const time = turns < 1 ? turns * ramp : ramp + (turns % 1) * cycle
    const p = platform!.position.fromArray(curve.evaluate(time))
    if (settle > 0) {
      const k = settle * 32, i = Math.min(31, Math.floor(k))
      const fraction = (tail[i] + (tail[i + 1] - tail[i]) * (k - i)) / tail[0]
      p.sub(rest).multiplyScalar(fraction).add(rest)
    }
    // motion.apply has already restored the dynamic parent and the mount
    // position. Re-sampling the same timestamp must not accumulate offsets.
    const child = rpm ? group.children.find(c => c.visible && wares.has(c as Group)) as Group | undefined : undefined
    if (!child) return payload.release()
    v.copy(p).sub(rest)
    for (let node = platform!.parent; node && node !== group; node = node.parent)
      v.multiply(node.scale).applyQuaternion(node.quaternion)
    payload.apply(child, v)
  }
  return { apply, dispose() { payload.release(); platform.position.copy(rest) } }
}

function tower(group: Group, installed: PlaybackMachine['installed']) {
  const model = group.getObjectByName('mod-tower')
  const clip = model && AnimationClip.findByName(model.animations, 'Shuttle_transfer')
  if (!clip?.tracks.length) throw Error('Missing stacker shuttle clip')
  const tracks = clip.tracks.map(track => {
    const [name, property] = track.name.split('.')
    const node = model!.getObjectByName(name)
    if (!node || property !== 'position' || track.getInterpolation() !== InterpolateLinear)
      throw Error('Unexpected stacker shuttle track')
    const curve = track.InterpolantFactoryMethodLinear()
    return (at: number) => node.position.fromArray(curve.evaluate(at * clip.duration))
  })
  const anchor = (name: string) => {
    const node = model!.getObjectByName(name)
    if (!node) throw Error('Missing stacker anchor ' + name)
    return (out = new Vector3()) => group.worldToLocal(node.getWorldPosition(out))
  }
  const contact = anchor('HOPPER_CONTACT_DATUM_ANCHOR')()
  const home = anchor('SHUTTLE_HOME_DATUM_ANCHOR')()
  const seat = anchor('LABWARE_PLACEMENT_ORIGIN_ANCHOR')
  const lift = clip.tracks.find(t => t.name === 'SHUTTLE_Z_PLATFORM.position')
  if (!lift) throw Error('Missing stacker lift track')
  let peak = 0
  for (let i = 1; i < lift.times.length; i++)
    if (lift.values[3 * i + 1] > lift.values[3 * peak + 1]) peak = i
  const pickup = lift.times[peak] / clip.duration
  const payload = carriedOffset(group)
  const delta = new Vector3()
  return {
    apply({ shuttle, carrier }: ModulePose) {
      for (const project of tracks) project(shuttle)
      if (carrier) {
        const node = installed.get(carrier)
        if (!node || node.parent !== group || !node.visible) throw Error('Missing stacker carrier at transfer')
        // The exported clip is a round trip. The empty platform first travels
        // beneath the hopper. Pick up at physical contact, not at clip start.
        // A store samples this same path in reverse, including the hand-off.
        seat(delta)
        if (shuttle < pickup && delta.y < contact.y) delta.copy(contact)
        payload.apply(node, delta.sub(home))
      } else payload.release()
    },
    dispose() { payload.release(); for (const project of tracks) project(0) },
  }
}

/** The motion track owns the gripper and reader lid. Only project independent joints here. */
export function createModuleView(machine: PlaybackMachine, layout: ReplayLayout, track: ModuleTrack,
  setRailLights: (on: boolean) => void, cues: readonly Cue[] = []) {
  type View = { apply(state: ModulePose, ms: number): void; dispose?(): void }
  const views = new Map<string, View>()
  const indicators = new Map<string, { lights: ReturnType<typeof moduleIndicators>, read: ReturnType<typeof thermalDisplay> }>()
  const initialRails = machine.cabinLights ?? true
  let rails: boolean | undefined
  let run: LampMode | undefined, waiting: string | undefined
  let state: ReturnType<ModuleTrack['sample']> | undefined
  let time = 0
  function projectLights() {
    if (!state) return
    if (rails !== state.railLights) setRailLights(state.railLights)
    rails = state.railLights
    machine.syncLamps(rails, run, state.statusBar, -1)
    for (const [id, { lights, read }] of indicators)
      lights.apply(state.modules.get(id)!, read(time), run, id === waiting)
  }
  const wares = new Set<Group>()
  for (const w of layout.wares.values()) {
    const g = machine.installed.get(w.instance)
    if (g) wares.add(g)
  }
  for (const [id, slot] of layout.modules) {
    const item = layout.assembly[slot]
    const group = item && machine.installed.get(item.id)
    if (!group) throw Error('Missing installed module at ' + slot)
    if (['temperature', 'shaker', 'cycler'].includes(group.name) || group.name.startsWith('stacker')) {
      indicators.set(id, {
        lights: moduleIndicators(group, machine.lampBrightness),
        read: thermalDisplay(id, track.history(id), cues),
      })
    }
    if (group.name === 'shaker') views.set(id, shaker(group, wares))
    if (group.name.startsWith('stacker')) views.set(id, tower(group, machine.installed))
    if (group.name === 'cycler')
      views.set(id, { apply(state) { projectJoint(group, 'lid', state.opening) } })
  }
  return {
    apply(ms: number) {
      time = ms
      state = track.sample(ms, initialRails)
      projectLights()
      for (const [id, view] of views) view.apply(state.modules.get(id)!, ms)
    },
    setIndicatorMode(mode: LampMode | undefined, attention?: string) {
      if (mode === run && attention === waiting) return
      run = mode
      waiting = attention
      projectLights()
    },
    dispose() {
      state = undefined
      if (rails !== initialRails) setRailLights(initialRails)
      machine.syncLamps(initialRails)
      for (const { lights } of indicators.values()) lights.dispose()
      for (const view of views.values()) view.dispose?.()
    },
  }
}
