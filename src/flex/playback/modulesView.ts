import { AnimationClip, InterpolateLinear, Mesh, MeshStandardMaterial, Vector3, type Group } from 'three'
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
  const node = model!.getObjectByName('STATUS_LIGHT_MESH')
  const lens = node instanceof Mesh && node.material instanceof MeshStandardMaterial ? node : undefined
  const source: MeshStandardMaterial | undefined = lens?.material
  let pulse: MeshStandardMaterial | undefined
  function unbind() {
    if (lens && pulse && source) {
      if (lens.material === pulse) lens.material = source
      pulse.dispose()
      pulse = undefined
    }
  }
  const colors = new Map([['red','error'],['green','running'],['blue','attention'],['white','idle']])
  return {
    apply({ shuttle, identify, carrier }: ModulePose, ms: number) {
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
      if (!identify || !source || !lens) return unbind()
      if (!pulse) lens.material = pulse = source.clone()
      const swatch = colors.get(identify.color) ?? 'idle'
      pulse.emissive.set(identify.color === 'yellow' ? 'yellow'
        : source.userData.flexVisualLamp?.states?.[swatch]?.[0] ?? 'white')
      pulse.emissiveIntensity = 0.25 * (1 + Math.cos(2 * Math.PI * (ms - identify.at) / 1500))
    },
    dispose() { payload.release(); unbind(); for (const project of tracks) project(0) },
  }
}

// syncLamps handles the cabin and steady status bar. Do not start its real-time
// confirm/disco timers during file playback. Tint the strip on the movie clock.
function lightView(machine: PlaybackMachine, setRailLights: (on: boolean) => void) {
  const strip = new Set<MeshStandardMaterial>()
  machine.root.traverse(node => {
    if (!(node instanceof Mesh)) return
    for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
      const lamp = mat.userData.flexVisualLamp
      if (lamp?.channel === 'status' && lamp.kind === 'robot') strip.add(mat)
    }
  })
  let last: boolean | undefined
  const restore = new Map<MeshStandardMaterial, MeshStandardMaterial['emissive']>()
  function dispose() {
    for (const [mat, color] of restore) mat.emissive.copy(color)
    restore.clear()
  }
  return {
    apply({ railLights, statusBar }: ReturnType<ModuleTrack['sample']>) {
      if (last !== railLights) setRailLights(railLights)
      last = railLights
      dispose()
      const transient = statusBar === 'success' || statusBar === 'paused' || statusBar === 'recovery'
      machine.syncLamps(railLights, undefined, transient ? 'idle' : statusBar, -1)
      if (transient) for (const mat of strip) {
        const color = mat.userData.flexVisualLamp.states?.[statusBar]?.[0]
        if (color !== undefined) {
          restore.set(mat, mat.emissive.clone())
          mat.emissive.set(color)
        }
      }
    },
    dispose,
  }
}

/** The motion track owns the gripper and reader lid. Only project independent joints here. */
export function createModuleView(machine: PlaybackMachine, layout: ReplayLayout, track: ModuleTrack, setRailLights: (on: boolean) => void) {
  type View = { apply(state: ModulePose, ms: number): void; dispose?(): void }
  const views = new Map<string, View>()
  const lights = lightView(machine, setRailLights)
  const wares = new Set<Group>()
  for (const w of layout.wares.values()) {
    const g = machine.installed.get(w.instance)
    if (g) wares.add(g)
  }
  for (const [id, slot] of layout.modules) {
    const item = layout.assembly[slot]
    const group = item && machine.installed.get(item.id)
    if (!group) throw Error('Missing installed module at ' + slot)
    if (group.name === 'shaker') views.set(id, shaker(group, wares))
    if (group.name.startsWith('stacker')) views.set(id, tower(group, machine.installed))
    if (group.name === 'cycler')
      views.set(id, { apply(state) { projectJoint(group, 'lid', state.opening) } })
  }
  return {
    apply(ms: number) {
      const state = track.sample(ms)
      lights.apply(state)
      for (const [id, view] of views) view.apply(state.modules.get(id)!, ms)
    },
    dispose() {
      lights.dispose()
      for (const view of views.values()) view.dispose?.()
    },
  }
}
