import * as T from 'three'
import { contactPhase, grip } from '../flex/visual/manualAction'
import { dressing, usbSocket } from './powerModels'
import { benchOrigin } from './worktop'
import { usbBank } from '../bench/wiring'
import { disposeBenchPower } from './benchPower'
import type { InstallPose } from '../flex/runtime/install'

export function portPosition(port: number) {
  const { sign, index } = usbBank(port)
  const p = usbSocket(sign, index)
  return new T.Vector3(...p).multiplyScalar(0.001).add(benchOrigin)
}

// The short plug and socket indications stay available even when the user
// hides the static cable loom. Both visuals share the same port coordinates.
export function previewUSB(scene: T.Scene, ports: number[], showCable: boolean) {
  const root = new T.Group()
  root.name = 'Installation · USB'
  const sockets = new T.Group()
  const plug = new T.Group()
  const kit = dressing()
  kit.plug('usbA', [0, 0, 0], [1, 0, 0])
  kit.bake(plug)
  if (showCable) {
    const path = new T.CatmullRomCurve3([
      new T.Vector3(41, 0, 0),
      new T.Vector3(60, -2, 0),
      new T.Vector3(80, -20, -5),
      new T.Vector3(88, -80, -12),
    ])
    const lead = new T.Mesh(
      new T.TubeGeometry(path, 42, 2.2, 12, false),
      new T.MeshStandardMaterial({ color: 0x20262d, roughness: 0.58 }),
    )
    lead.layers.set(1)
    lead.userData.owned = true
    plug.add(lead)
  }
  plug.scale.setScalar(0.001)
  plug.visible = sockets.visible = false
  root.add(sockets, plug)
  scene.add(root)

  const shape = new T.Shape()
  function outline(path: T.Path, x: number, y: number, r: number) {
    path
      .moveTo(-x + r, -y)
      .lineTo(x - r, -y)
      .quadraticCurveTo(x, -y, x, -y + r)
      .lineTo(x, y - r)
      .quadraticCurveTo(x, y, x - r, y)
      .lineTo(-x + r, y)
      .quadraticCurveTo(-x, y, -x, y - r)
      .lineTo(-x, -y + r)
      .quadraticCurveTo(-x, -y, -x + r, -y)
  }
  outline(shape, 8.85, 4.55, 1.1)
  const hole = new T.Path()
  outline(hole, 8.35, 4.05, 0.75)
  shape.holes.push(hole)
  const frame = new T.ShapeGeometry(shape)
  const free = new T.MeshBasicMaterial({ color: 0x51f3ce, toneMapped: false })
  const used = new T.MeshBasicMaterial({ color: 0xd38b4f, toneMapped: false })
  const zones = Array.from({ length: 8 }, (_, i) => {
    const id = i + 1,
      sign = id > 4 ? 1 : -1
    const center = portPosition(id)
    center.x += sign * 0.0005
    const marker = new T.Mesh(frame, ports.includes(id) ? free : used)
    marker.name = 'USB-' + id
    marker.position.copy(center)
    marker.rotation.y = (sign * Math.PI) / 2
    marker.scale.setScalar(0.001)
    marker.layers.set(1)
    sockets.add(marker)
    return { id, sign, center }
  })
  const ray = new T.Raycaster()
  function pick(x: number, y: number, camera: T.PerspectiveCamera) {
    if (!sockets.visible) return
    // A second click can arrive after changing banks but before the next draw.
    camera.updateMatrixWorld()
    ray.setFromCamera(new T.Vector2(x, y), camera)
    for (const { id, sign, center } of zones) {
      if (!ports.includes(id) || (camera.position.x - center.x) * sign < 0) continue
      const distance = (center.x - camera.position.x) / ray.ray.direction.x
      if (distance < 0 || distance > 1.05) continue
      const hit = ray.ray.at(distance, new T.Vector3()).sub(center)
      if (Math.abs(hit.y) < 0.0076 && Math.abs(hit.z) < 0.013) return id
    }
  }
  function sample(pose: InstallPose) {
    sockets.visible = pose.step === 'choose'
    plug.visible = !!pose.port && pose.insertion > 0
    if (!plug.visible || !pose.port) return
    const sign = pose.port > 4 ? 1 : -1
    const u = T.MathUtils.smoothstep(pose.insertion, 0.21, 0.77)
    plug.position.copy(portPosition(pose.port))
    plug.position.x += sign * (1 - u) * 0.086
    plug.rotation.y = sign === 1 ? 0 : Math.PI
    const opacity = T.MathUtils.smoothstep(pose.insertion, 0, 0.13)
    plug.traverse((child) => {
      if (child instanceof T.Mesh) {
        child.material.transparent = true
        child.material.opacity = opacity
      }
    })
  }
  function dispose() {
    disposeBenchPower(plug)
    frame.dispose()
    free.dispose()
    used.dispose()
    root.removeFromParent()
  }
  function hands(pose: InstallPose, removing = false) {
    if (!pose.port || pose.step !== 'plug') return
    const axis = new T.Vector3(pose.port > 4 ? 1 : -1, 0, 0)
    const point = plug.localToWorld(new T.Vector3(22, 0, 0))
    const t = pose.insertion
    const smooth = T.MathUtils.smoothstep
    const weight = smooth(t, 0.018, 0.19) * (1 - smooth(t, 0.79, 0.99))
    const approaching = (t < 0.5) !== removing
    const hand = pose.port > 4 ? 1 : -1
    // The other hand gathers slack behind the shell, clear of the sockets.
    const slack = plug.localToWorld(new T.Vector3(88, -72, -11))
    const steady = smooth(t, 0, 0.154) * (1 - smooth(t, 0.846, 1))
    const brace = grip(slack, 'pinch', steady, hand === 1 ? -1 : 1, axis, 0, 'brace', contactPhase(steady, approaching))
    const lead = grip(point, 'plug', weight, hand, axis, 0, 'lead', contactPhase(weight, approaching))
    return { grips: [lead, brace] }
  }
  return { pick, sample, hands, dispose }
}
