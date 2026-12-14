import * as T from 'three'
import type { MotionStep } from '../runtime/install.ts'
import { fadeGroup, node, stage, type MotionKit } from './installationKit.ts'
import { modulePlug } from './installProps.ts'

const { smoothstep: smooth, lerp } = T.MathUtils

// R17 is supported by two screws at B1. The two A1 screws and two rear
// extension screws leave with the old plates. Reuse the actual B1 meshes
// during tightening and restore the module's own heads for its final pose.
function cyclerScrews(kit: MotionKit, plates: T.Group[]) {
  const { preview, paints, tool, module } = kit
  const screws = plates.flatMap((plate, i) =>
    (i === 1 ? ['RIGHT', 'LEFT'] : ['LEFT', 'RIGHT']).map((side) => {
      const screw = node(plate, 'DECK_INSTALL_SCREW_' + side)
      preview.attach(screw)
      return {
        shared: i < 2 && kit.shared?.includes(i === 0 ? 'B1' : 'A1'),
        screw,
        home: screw.position.clone(),
        fade: fadeGroup(screw, paints),
      }
    }),
  )
  const original = screws.filter((screw) => !screw.shared)
  const fittedPair = screws.slice(0, 2)
  const heads = ['LEFT', 'RIGHT'].map((side) => node(module, 'TC2_B1_DECK_SOCKET_HEAD_' + side))
  const show = fadeGroup(tool, paints)
  const turns = 4 * Math.PI

  return (time: number) => {
    // Each interval is a downstroke, spin, withdrawal and short transfer.
    // Use extra clearance when crossing the closed housing between screws.
    const tightening = time >= 5
    const active = tightening ? fittedPair : original
    const count = active.length
    const t = tightening ? 1 - T.MathUtils.clamp((time - 5) / 0.7, 0, 1) : Math.min(time, 1)
    const phase = t * (count - 0.2)
    const fitted = tightening && t === 0
    for (const head of heads) head.visible = fitted
    const index = Math.min(Math.floor(phase), count - 1)
    const local = phase - index
    const at = active[index].home
    const next = active[Math.min(index + 1, count - 1)].home
    tool.position.lerpVectors(at, next, smooth(local, 0.8, 1))
    const height = tightening ? 0.092 : 0.064
    tool.position.y +=
      lerp(height, -0.00345, smooth(local, 0, 0.21)) +
      0.005 * smooth(local, 0.21, 0.55) +
      (height - 0.00155) * smooth(local, 0.55, 0.8)
    tool.rotation.y = turns * smooth(local, 0.21, 0.55)
    show(smooth(phase, 0, 0.12) * (1 - smooth(phase, count - 0.32, count - 0.2)))
    for (let i = 0; i < screws.length; i++) {
      const { screw, home, fade } = screws[i]
      const order = active.indexOf(screws[i])
      const p = order >= 0 ? phase - order : 1
      const spin = smooth(p, 0.21, 0.55)
      const lift = smooth(p, 0.55, 0.8)
      screw.rotation.y = turns * spin
      screw.position.y = home.y + 0.005 * spin + (height - 0.00155) * lift
      fade(fitted ? 0 : 1 - smooth(lift, 0.36, 0.86))
    }
  }
}

// Millimetres relative to B1. The exhaust extends to Z=-338, beyond the
// rear lip at -278.3. Tip it into the opening first, then feed it under
// the rear rail. The temporary 11 mm leftward shift clears the right ledge.
// The front of the tray is at Z=6.45 and must finish behind the Z=7.5 rail.
// All values describe this mesh pair, not calibrated machine travel.
function seatCycler(module: T.Group, time: number) {
  const t = time - stage.seat
  const tilt = smooth(t, 0.02, 0.31)
  const angle = T.MathUtils.degToRad(36) * tilt * (1 - smooth(t, 0.61, 0.885))
  const sin = Math.sin(angle)
  const dx = -11 * smooth(t, 0.19, 0.36) * (1 - smooth(t, 0.88, 0.955))
  const dz = lerp(73 - 101 * tilt, -105.5 * sin, smooth(t, 0.32, 0.55))
  const dy = lerp(225, 287 * sin + 7, smooth(t, 0.43, 0.61)) - 7 * smooth(t, 0.95, 1)
  const arrival = 1 - smooth(time, 2, 2.95)
  module.position.set(dx, dy + 14 * arrival, dz + 39 * arrival).multiplyScalar(0.001)
  module.rotation.x = -angle
}

// Evaluate the exported six-track clip directly at the requested phase,
// including the liner and pins. Paused playback permits arbitrary seeking.
function lidTrack(module: T.Group) {
  const model = node(module, 'mod-cycler')
  const clip = T.AnimationClip.findByName(model.animations, 'R10_TC_Lid_Open')
  if (!clip) throw new Error('Missing cycler lid animation')
  const mixer = new T.AnimationMixer(model)
  const action = mixer.clipAction(clip).setLoop(T.LoopOnce, 1)
  action.clampWhenFinished = true
  action.paused = true
  action.play()
  return (progress: number) => {
    action.time = clip.duration * progress
    mixer.update(0)
  }
}

export function cyclerMotion(kit: MotionKit): (step: MotionStep, progress: number) => void {
  const { module, tile, rearTile, cover, preview, paints, geometry } = kit
  if (!rearTile || !cover) throw new Error('Missing A1 plate or expansion cover')
  const plates = [tile, rearTile, cover]
  const screwMotion = cyclerScrews(kit, plates)
  const remaining = plates.filter((plate, i) => {
    if (i >= 2 || !kit.shared?.includes(i === 0 ? 'B1' : 'A1')) return true
    plate.visible = false
    return false
  })
  const lift = remaining.map((plate, i) => {
    const fade = fadeGroup(plate, paints)
    const start = plate.position.y
    return (time: number) => {
      const local = time - stage.lift - i * 0.19
      plate.position.y = start + 0.083 * smooth(local, 0, 0.6)
      fade(1 - smooth(local, 0.35, 0.6))
    }
  })
  const show = fadeGroup(module, paints)
  const lid = lidTrack(module)
  const plugs = [false, true].map((power) => {
    const plug = modulePlug(power, 'cycler')
    preview.add(plug.root)
    plug.root.traverse((part) => {
      if (part instanceof T.Mesh) {
        geometry.add(part.geometry)
        paints.add(part.material)
      }
    })
    const at = power ? new T.Vector3(-52, -57.3, -132) : new T.Vector3(-41.4, -53.85, -160.2)
    const socket = new T.Vector3()
    return (time: number) => {
      socket.copy(at).applyQuaternion(module.quaternion).addScaledVector(module.position, 1000)
      const progress = power ? smooth(time, 3.43, 3.99) : smooth(time, 3.01, 3.55)
      plug.sample(progress, { socket, roll: module.rotation.x, offset: 0, angle: 0, elevation: 0 })
    }
  })

  return (step, progress) => {
    const time = stage[step] + progress
    for (const plate of lift) plate(time)
    show(smooth(time, 2.02, 2.53))
    lid(T.MathUtils.clamp((time - 5.7) / 0.3, 0, 1))
    seatCycler(module, time)
    for (const plug of plugs) plug(time)
    screwMotion(time)
  }
}
