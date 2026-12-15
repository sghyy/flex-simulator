import * as T from 'three'
import type { InstrumentPart } from '../runtime/instruments.ts'
import type { Motion, Shot } from './instrumentMotion.ts'
import { contactPhase, grip as hold, marker, driverFrame, type HandFrame } from './manualAction.ts'
import { hexDriver } from './installProps.ts'
import { createGantry, plateRight } from './gantry.ts'

type Point = [number, number, number]
const mm = ([x, y, z]: Point) => new T.Vector3(x, y, z).multiplyScalar(0.001)
const smooth = (t: number, a: number, b: number) => T.MathUtils.smoothstep(t, a, b)
type Rig = ReturnType<typeof createGantry>

// Local Y-up millimetres of the GLB faces. The right carriage point belongs
// to rightLift, the others to the instrument's mount, not world coordinates.
export function fasteners(part: InstrumentPart | 'carriage'): Point[] {
  if (part === 'carriage') return [[57.35, 345.575, 61.102]]
  if (part === 'grip')
    return [
      [30.96, 61, 10.8],
      [30.96, -55.5, 10.8],
    ]
  if (part.startsWith('head'))
    return [
      [-21.85, 29.2, 110.52],
      [74.8, -104.3, 110.52],
      [48.85, 29.2, 110.52],
      [-47.8, -104.3, 110.52],
    ]
  const face = part.startsWith('eight') ? 94.38 : 63.38
  return [
    [-32, 1.5, face],
    [-32, -85.4, face],
  ]
}

function shot(parent: T.Object3D, target: Point, offset: Point): Shot {
  return { target: parent.localToWorld(mm(target)), offset: mm(offset) }
}
function release(group: T.Object3D) {
  group.removeFromParent()
  const paints = new Set<T.Material>()
  group.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.geometry.dispose()
      paints.add(o.material)
    }
  })
  for (const m of paints) m.dispose()
}

// Some sockets in the static LOD are a shallow decal only. Give the captive
// face its own moving annulus and a real hex recess during engagement.
function cap(radius: number) {
  const shape = new T.Shape()
  shape.absarc(0, 0, radius, 0, Math.PI * 2, false)
  const hole = new T.Path()
  for (let i = 0; i < 6; i++) {
    const phi = (i * Math.PI) / 3
    const r = 2.62 / Math.sqrt(3)
    if (i === 0) hole.moveTo(r, 0)
    else hole.lineTo(r * Math.cos(phi), r * Math.sin(phi))
  }
  hole.closePath()
  shape.holes.push(hole)
  const metal = new T.MeshStandardMaterial({ color: 0x6a737a, metalness: 0.78, roughness: 0.38 })
  const face = new T.Mesh(
    new T.ExtrudeGeometry(shape, {
      depth: 1.12,
      bevelSize: 0.045,
      bevelThickness: 0.045,
      bevelSegments: 2,
      curveSegments: 12,
    }),
    metal,
  )
  face.position.z = -1.12
  const shadow = new T.Mesh(
    new T.CircleGeometry(radius, 32),
    new T.MeshStandardMaterial({ color: 0x191d22 }),
  )
  shadow.position.z = -1.08
  const g = new T.Group()
  g.add(face, shadow)
  g.name = 'Install.Captive'
  g.scale.setScalar(0.001)
  g.children.forEach((o) => o.layers.set(1))
  return g
}

const insertion = 2150
const turnTime = 1930

// The narrow tools have no room for two palms side by side. Stagger the
// grip vertically on the front shell so the supporting hand can stay below
// the screw line while the other hand takes the driver. These are centres
// of cupped gloves: the curled middle knuckle projects ~45 mm toward the
// housing. Putting the centre on the decal sends the fingers through it.
function handles(part: InstrumentPart | 'carriage'): [Point, Point] {
  if (part === 'carriage') return [[18, 256, 108], [57, 346, 61]]
  if (part === 'grip') return [[1, -36, 180], [42, 108, 176]]
  if (part.startsWith('head')) return [[-62, -157, 157], [90, -24, 157]]
  const z = part.startsWith('eight') ? 140 : 109
  return [[-44, -143, z + (part.startsWith('eight') ? 0 : 6)], [18, 16, z]]
}

function support(node: T.Object3D, local: Point, side: -1 | 1, weight: number, approaching: boolean) {
  const point = node.localToWorld(mm(local))
  const up = new T.Vector3(0, 1, 0).transformDirection(node.matrixWorld)
  return hold(point, 'support', weight, side, up, side === -1 ? 0.30 : 0.36, side === 1 ? 'lead' : 'brace',
    contactPhase(weight, approaching))
}

function lift(
  payload: T.Object3D,
  grips: HandFrame['grips'],
  remove: boolean,
  id: string,
  departing: boolean,
): HandFrame {
  const centre = grips[0].point.clone().lerp(grips[1].point, 0.5)
  return {
    grips, payload, departing,
    marker: marker(remove ? 'remove' : 'place', centre, 0.057, id),
  }
}

// Driven from absolute time, so skipping or reversing never accumulates
// rotations or changes a real instrument's transform.
export function toolMotion(preview: T.Group, part: InstrumentPart | 'carriage', remove: boolean): Motion {
  const grip = part === 'grip'
  const dual = part.startsWith('head')
  const carriage = part === 'carriage'
  const axis = grip ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 0, 1)
  const tools = new T.Group()
  tools.name = 'Install.Tools'
  preview.add(tools)
  const sockets = fasteners(part).map(mm)
  const [left, right] = handles(part)
  const driver = hexDriver()
  tools.add(driver)
  const heads = sockets.map(() => {
    const face = cap(dual ? 2.5 : 2.12)
    tools.add(face)
    return face
  })
  const rotation = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), axis)
  const first = carriage ? 0 : insertion
  const duration = first + turnTime * sockets.length + 220
  const time = (ms: number) => (remove ? duration - ms : ms)
  const approach = grip ? 0.148 : dual ? 0.225 : 0.19
  // Bracket the alignment stroke with a brief hold at the pins and a
  // loaded pause at the seat. The guiding hand only lets go afterwards.
  const slide = (ms: number) =>
    approach * (1 - smooth(ms, 90, first - 745)) + 0.012 * (1 - smooth(ms, first - 665, first - 340))
  function sample(ms: number) {
    const t = time(ms)
    if (!carriage) {
      preview.position.copy(axis).multiplyScalar(slide(t))
      preview.visible = t > 0
    }
    driver.visible = false
    for (const [i, socket] of sockets.entries()) {
      const elapsed = t - first - i * turnTime
      const u = smooth(elapsed, 400, 1410)
      const face = heads[i]
      face.position.copy(socket).addScaledVector(axis, 0.00118 + 0.00132 * (1 - u))
      face.quaternion.copy(rotation)
      face.rotateZ(-Math.PI * 4 * u)
      if (elapsed < 0 || elapsed >= turnTime) continue
      const withdrawn = 1 - smooth(elapsed, 0, 370) + smooth(elapsed, 1450, 1860)
      // Withdraw, then carry the same driver to the next socket in free
      // space. Returning through the operator between each turn would jump
      // both the wrist and the shaft. Retain the exact engagement depth.
      const distance = 0.083 * withdrawn
      driver.visible = true
      driver.position.copy(face.position).addScaledVector(axis, distance - 0.001)
      if (i + 1 < sockets.length && elapsed > 1620) {
        const next = sockets[i + 1].clone().addScaledVector(axis, 0.0025)
        driver.position.lerp(next.addScaledVector(axis, distance - 0.001), smooth(elapsed, 1620, turnTime))
      }
      driver.quaternion.copy(face.quaternion)
      driver.rotateX(Math.PI / 2)
    }
  }
  function view(): Shot {
    // Frame both heads and the whole travel of the driver from the fixed
    // mount. Neither screw selection nor the moving preview steers the eye.
    if (carriage) return shot(preview.parent!, [0, -32, 50], [-141, 18, 783])
    if (grip) return shot(preview.parent!, [46, -75, 52], [212, 43, 824])
    return shot(preview.parent!, dual ? [12, -82, 85] : [-10, -84, 84], [145, 28, 918])
  }
  return {
    duration,
    sample,
    hands(ms) {
      const t = time(ms)
      const carrying = !carriage && t < first
      // The seated mount supports the instrument while the operator steps
      // away to borrow the driver. Release after the guiding palm, then
      // plant the brace again before the bit engages the first socket.
      const steady = carrying ? 1 - smooth(t, first - 195, first)
        : smooth(t, first + 35, first + 285)
      const contact = steady * (1 - smooth(t, duration - 270, duration))
      const brace = support(preview, left, -1, contact, (!carrying && t < first + 330) !== remove)
      if (carrying) {
        if (!remove) preview.visible = true
        if (!preview.visible) return
        const lead = support(preview, right, 1, 1 - smooth(t, first - 275, first - 60), remove)
        return lift(preview, [brace, lead], remove, 'mount-' + part, remove && t <= 240)
      }
      const active = T.MathUtils.clamp(Math.floor((t - first) / turnTime), 0, sockets.length - 1)
      const local = t - first - active * turnTime
      const screw = preview.localToWorld(sockets[active].clone())
      const cue = marker(remove ? 'loosen' : 'tighten', screw, 0.042)
      const spin = -Math.PI * 4 * smooth(local, 400, 1410)
      const weight = smooth(t, first + 74, first + 352) * (1 - smooth(t, duration - 505, duration - 220))
      return driverFrame(driver, spin, weight, cue, brace, (t < first + 330) !== remove)
    },
    view,
    dispose() {
      release(tools)
    },
  }
}

export function plateMotion(plate: T.Group, rig: Rig, releasePlate: boolean): Motion {
  const start = rig.read()
  const duration = 2110
  return {
    duration,
    sample(ms) {
      const t = releasePlate ? duration - ms : ms
      const progress = smooth(t, 0, 540)
      rig.apply({ ...start, right: T.MathUtils.lerp(plateRight, start.left, progress) })
      plate.visible = t > 350
      plate.position.z = 0.175 * (1 - smooth(t, 350, 1460)) + 0.015 * (1 - smooth(t, 1510, 1820))
    },
    hands(ms) {
      const t = releasePlate ? duration - ms : ms
      if (t <= 350) return
      const weight = 1 - smooth(t, 1880, duration)
      const left = support(plate, [-49, -39, 60], -1, weight, releasePlate)
      const right = support(plate, [76, -39, 60], 1, weight, releasePlate)
      return lift(plate, [left, right], releasePlate, 'bridge-96', releasePlate && t <= 580)
    },
    view() {
      return shot(plate.parent!, [14, -39, 45], [145, 27, 820])
    },
  }
}

export function carriageMotion(rightLift: T.Object3D, rig: Rig, lock: boolean): Motion {
  const start = rig.read()
  const preview = new T.Group()
  rightLift.add(preview)
  const drive = toolMotion(preview, 'carriage', !lock)
  const delay = lock ? 530 : 0
  return {
    duration: drive.duration + delay,
    sample(ms) {
      if (lock)
        rig.apply({ ...start, right: T.MathUtils.lerp(start.right, plateRight, smooth(ms, 0, delay)) })
      preview.visible = ms >= delay
      drive.sample(Math.max(0, ms - delay))
    },
    hands(ms) {
      if (ms >= delay) return drive.hands?.(ms - delay)
    },
    view(ms) {
      return drive.view!(ms - delay)
    },
    dispose() {
      drive.dispose!()
      preview.removeFromParent()
    },
  }
}

// Only the removable upper chute and its cover leave the carrier. The plate,
// front panel and any connected Stacker remain installed throughout.
export function temporaryChute(module: T.Group) {
  const chute = module.getObjectByName('mod-chute')
  if (!chute) throw new Error('Missing chute')
  // Both siblings travel together. Use one preview identity for the lift
  // and return, without reparenting or translating the installed hardware.
  const bundle = new T.Group()
  bundle.name = 'Install.ServiceChute'
  const parts = [chute, module.getObjectByName('mod-chuteCover')].flatMap((o) =>
    o ? [{ o, visible: o.visible }] : [],
  )
  for (const { o } of parts) bundle.add(o.clone())
  const shell = bundle.children[0]
  function restore() {
    for (const { o, visible } of parts) o.visible = visible
    bundle.removeFromParent()
  }
  function motion(putBack: boolean): Motion {
    if (!bundle.parent) module.add(bundle)
    bundle.visible = false
    const duration = 2220
    return {
      duration,
      sample(ms) {
        const t = putBack ? duration - ms : ms
        for (const { o, visible } of parts) o.visible = visible && t <= 0
        bundle.visible = t > 0 && t < duration
        bundle.position.y = 0.097 * smooth(t, 90, 1120)
        bundle.position.z = 0.34 * smooth(t, 960, duration)
      },
      hands(ms) {
        if (!bundle.visible) return
        const t = putBack ? duration - ms : ms
        const weight = smooth(t, 0, 215)
        const left = support(shell, [-20, 103, 78], -1, weight, !putBack)
        const right = support(shell, [148, 103, 78], 1, weight, !putBack)
        return lift(bundle, [left, right], !putBack, 'service-chute', !putBack && ms > duration - 200)
      },
      view() {
        return shot(module, [64, 118, 18], [-140, 345, 873])
      },
    }
  }
  return { restore, motion }
}
