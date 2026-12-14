import * as T from 'three'
import type { InstrumentPart } from '../runtime/instruments.ts'
import type { Motion, Shot } from './instrumentMotion.ts'
import { grip as hold, marker, driverFrame } from './manualAction.ts'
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
  const slide = (ms: number) =>
    approach * (1 - smooth(ms, 90, first - 350)) + 0.012 * (1 - smooth(ms, first - 400, first - 80))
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
      // Over the first and last few frames the tool travels out of shot.
      const distance = 0.087 * withdrawn + 0.34 * withdrawn ** 4
      driver.visible = distance < 0.39
      driver.position.copy(face.position).addScaledVector(axis, distance - 0.001)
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
      if (carrying) {
        if (!remove) preview.visible = true
        const centre = preview.localToWorld(
          mm(grip ? [22, 12, 53] : dual ? [13, -42, 102] : [-13, -55, part.startsWith('eight') ? 106 : 77]),
        )
        const weight = smooth(t, 0, 260) * (1 - smooth(t, first - 290, first))
        const grips = dual
          ? ([-1, 1] as const).map((side) =>
              hold(
                centre.clone().addScaledVector(new T.Vector3(1, 0, 0), side * 0.077),
                'support',
                weight,
                side,
              ),
            )
          : [hold(centre, 'support', weight)]
        const cue = remove ? 'remove' : 'place'
        return { grips, marker: marker(cue, centre, 0.057) }
      }
      const active = T.MathUtils.clamp(Math.floor((t - first) / turnTime), 0, sockets.length - 1)
      const local = t - first - active * turnTime
      const screw = preview.localToWorld(sockets[active].clone())
      const cue = marker(remove ? 'loosen' : 'tighten', screw, 0.042)
      const spin = -Math.PI * 4 * smooth(local, 400, 1410)
      return driverFrame(driver, spin, smooth(local, 10, 350) * (1 - smooth(local, 1450, 1840)), cue)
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
      plate.position.z = 0.175 * (1 - smooth(t, 350, 1700)) + 0.015 * (1 - smooth(t, 1640, 2020))
    },
    hands(ms) {
      const t = releasePlate ? duration - ms : ms
      if (t <= 350) return
      const centre = plate.localToWorld(mm([13, -39, 10]))
      const weight = smooth(t, 350, 600) * (1 - smooth(t, 1880, duration))
      return {
        grips: [hold(centre, 'support', weight)],
        marker: marker(releasePlate ? 'remove' : 'place', centre),
      }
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
  const parts = [chute, module.getObjectByName('mod-chuteCover')].flatMap((o) =>
    o ? [{ o, at: o.position.clone(), visible: o.visible }] : [],
  )
  function restore() {
    for (const { o, at, visible } of parts) {
      o.visible = visible
      o.position.copy(at)
    }
  }
  function motion(putBack: boolean): Motion {
    const duration = 2220
    return {
      duration,
      sample(ms) {
        const t = putBack ? duration - ms : ms
        for (const { o, at, visible } of parts) {
          o.visible = visible && t < duration
          o.position.copy(at)
          o.position.y += 0.097 * smooth(t, 90, 1120)
          o.position.z += 0.34 * smooth(t, 960, duration)
        }
      },
      hands(ms) {
        const centre = chute!.localToWorld(mm([64, 103, 34]))
        const weight = smooth(ms, 0, 215) * (1 - smooth(ms, duration - 280, duration))
        return {
          grips: [hold(centre, 'support', weight)],
          marker: marker(putBack ? 'place' : 'remove', centre),
        }
      },
      view() {
        return shot(module, [64, 118, 18], [-140, 345, 873])
      },
    }
  }
  return { restore, motion }
}
