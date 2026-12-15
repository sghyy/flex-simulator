import { Group, Matrix4, Mesh, Quaternion, Vector3 } from 'three'
import type { InstrumentAction, InstrumentMount, InstrumentPart } from '../runtime/instruments.ts'
import type { buildMachine } from './machine.ts'
import type { createGantry } from './gantry.ts'
import type { Motion } from './instrumentMotion.ts'
import { contactPhase, grip, marker } from './manualAction.ts'
import { scanC2 } from './probeScan.ts'
import geometry from '../../../data/kinematics/anchors.json' with { type: 'json' }
import registration from '../../../data/visual/registration.json' with { type: 'json' }

type Machine = Pick<ReturnType<typeof buildMachine>, 'anchors' | 'root' | 'installed'>
type Gantry = ReturnType<typeof createGantry>
const v = (x: number, y: number, z: number) => new Vector3(x, y, z).multiplyScalar(0.001)
const mix = (a: Vector3, b: Vector3, t: number) => a.clone().lerp(b, t)
function progress(time: number, start: number, end: number) {
  const t = Math.max(0, Math.min(1, (time - start) / (end - start)))
  return t * t * (3 - 2 * t)
}

// Reuse the finished model, with the tip as the pivot. The GLB also contains
// the dock and its label, which must stay on the pillar throughout the shot.
function borrow(root: Group, meshes: Mesh[], pivot: Vector3) {
  const body = new Group(),
    collar = new Group()
  body.name = 'Calibration.Probe'
  collar.name = 'Calibration.Collar'
  body.add(collar)
  body.position.copy(pivot)
  const restore = meshes.map((o) => o.visible)
  const local = new Matrix4()
    .makeTranslation(-pivot.x, -pivot.y, -pivot.z)
    .multiply(root.matrixWorld.clone().invert())
  for (const mesh of meshes) {
    const copy = mesh.clone(false)
    copy.applyMatrix4(local.clone().multiply(mesh.parent!.matrixWorld))
    const rotating = /^PROBE_(INDEX_COLLAR|LOCK_|ROTATION_ARROW)/.test(mesh.name)
    const holder = rotating ? collar : body
    holder.add(copy)
    mesh.visible = false
  }
  root.add(body)
  return {
    body,
    collar,
    dispose() {
      body.removeFromParent()
      meshes.forEach((mesh, i) => {
        mesh.visible = restore[i]
      })
    },
  }
}

function pipetteProbe(machine: Machine, tool: Group, part: InstrumentPart) {
  const { root } = machine
  const meshes: Mesh[] = []
  root.getObjectByName('device')?.traverse((o) => {
    if (o instanceof Mesh && o.name.startsWith('PROBE_')) meshes.push(o)
  })
  const pin = meshes.find((o) => o.name === 'PROBE_CONTACT_PIN')
  const head = part.startsWith('head'),
    eight = part.startsWith('eight')
  const ejector = tool.children.find(
    (o) => o.name === (head ? 'ejector96' : eight ? 'ejector8' : 'ejector1'),
  )?.position
  if (!pin || !ejector) throw new Error('Missing calibration probe or pipette ejector')
  root.updateWorldMatrix(true, true)
  if (!pin.geometry.boundingBox) pin.geometry.computeBoundingBox()
  const bounds = pin.geometry
    .boundingBox!.clone()
    .applyMatrix4(new Matrix4().copy(root.matrixWorld).invert().multiply(pin.matrixWorld))
  const dock = bounds.getCenter(new Vector3())
  dock.y = bounds.min.y
  const { body, collar, dispose } = borrow(root, meshes, dock)
  const rest = ejector.y
  // Primary nozzle in device coordinates, plus the local probe model length.
  if (part === 'grip') throw new Error('Pipette probe requires an instrument nozzle')
  const [x, y, z] = geometry.parts[part].anchors.A1
  const nozzle = v(x, z - registration.pipette.probeProjectionMm, -y)
  const tip = () => root.worldToLocal(tool.localToWorld(nozzle.clone()))
  const transfer = (out: boolean): Motion => {
    const end = tip()
    const away = dock.clone().add(v(-64, 0, 0))
    const clear = end.clone().add(v(0, -36, 0))
    const path = [
      [0, dock],
      [180, dock],
      [530, away],
      [850, new Vector3(away.x, clear.y, 0.042)],
      [1990, new Vector3(clear.x, clear.y, 0.042)],
      [2470, clear],
      [2860, end],
      [out ? 3810 : 3470, end],
    ] as const
    const duration = path[path.length - 1][0]
    const time = (ms: number) => Math.max(0, Math.min(duration, out ? ms : duration - ms))
    function at(t: number) {
      for (let i = 1; i < path.length; i++) {
        const [next, to] = path[i]
        const [prev, from] = path[i - 1]
        if (t <= next) return mix(from, to, progress(t, prev, next))
      }
      return end.clone()
    }
    return {
      duration,
      sample(ms) {
        const t = time(ms)
        body.position.copy(at(t))
        ejector.y = rest + 0.006 * progress(t, 2280, 2580)
        collar.rotation.y = -Math.PI * 0.5 * progress(t, 2860, 3330)
        // The wizard shows a gentle pull to check that the collar is locked.
        if (out && t > 3330 && t < duration) {
          body.position.y -= 0.0006 * Math.sin((Math.PI * (t - 3330)) / 240) ** 2
        }
      },
      hands(ms) {
        const point = body.localToWorld(v(0, 30, 0))
        const weight = progress(ms, 0, 180) * (1 - progress(ms, duration - 180, duration))
        const pose = grip(point, 'pinch', weight, 1, new Vector3(0, 1, 0), collar.rotation.y * 0.36,
          'lead', contactPhase(weight, ms < 180))
        // A narrow probe only needs one pinch. When it reaches the tool,
        // the other hand steadies the housing above the moving ejector.
        const t = time(ms)
        // The pause at 57% redirects the operator from the pillar to the
        // nozzle. Don't plant the support hand until that turn is over.
        // On return it must be free before the operator faces the pillar.
        const steady = out ? progress(t, 2210, 2710) : progress(t, 1730, 2160)
        const braceWeight = steady * (1 - progress(t, duration - 260, duration))
        // On the narrow housing brace at the front corner with the
        // fingers turned around the side, clear of the moving ejector.
        const gripPoint = head ? v(-62, -167, 157) : v(-44, -143, eight ? 140 : 119)
        const brace = grip(tool.localToWorld(gripPoint), 'support', braceWeight, -1,
          new Vector3(0, 1, 0).transformDirection(tool.matrixWorld), head || eight ? 0.30 : 0.42, 'brace',
          contactPhase(braceWeight, out ? t < 2710 : t > duration - 260))
        const pickup = out ? 'probe' : 'returnProbe'
        const seat = out ? tip() : dock
        const cue =
          ms < duration * 0.57
            ? marker(pickup, point, 0.037)
            : marker('place', root.localToWorld(seat.clone().add(v(0, 30, 0))), 0.044)
        return { grips: [pose, brace], marker: cue }
      },
      view(ms) {
        const t = time(ms)
        const target = root.localToWorld(at(t).add(v(0, 30, 0)))
        const travel = progress(t, 460, 1080) * (1 - progress(t, 1760, 2420))
        const offset = mix(v(-160, 25, 116), head ? v(70, 8, 159) : v(52, 13, 154), progress(t, 720, 2020))
        offset.z += travel * 0.23
        offset.y += travel * 0.048
        return { target, offset: offset.multiplyScalar(1.72) }
      },
    }
  }
  return {
    motion(action: InstrumentAction, rig: Gantry, mount: InstrumentMount): Motion {
      if (action === 'attachProbe' || action === 'removeProbe') return transfer(action === 'attachProbe')
      if (action !== 'calibrate') throw new Error('Invalid pipette probe action')
      return scanC2(machine, rig, mount, body, tip, head)
    },
    dispose() {
      ejector.y = rest
      dispose()
    },
  }
}

function gripperPin(machine: Machine, tool: Group) {
  const { root } = machine
  const slide = tool.children.find((o) => o.name === 'zLift')
  const front = tool.children.find((o) => o.name === 'jawLeft')
  const rear = tool.children.find((o) => o.name === 'jawRight')
  let mesh: Mesh | undefined
  slide?.traverse((o) => {
    if (o instanceof Mesh && o.material.name === 'R11_GRIPPER_PIN') mesh = o
  })
  if (!slide || !front || !rear || !mesh) throw new Error('Missing gripper pin or jaws')
  root.updateWorldMatrix(true, true)
  // R11 pin is stored lengthwise with its short end towards the operator.
  // Measured centres of the end faces in the zLift GLB.
  const dock = root.worldToLocal(slide.localToWorld(v(30.521, -75.931, 87.121)))
  const axis = v(0, -1.518, -25.956).normalize()
  const upright = new Quaternion().setFromUnitVectors(axis, new Vector3(0, 1, 0))
  const { body, dispose } = borrow(root, [mesh], dock)
  const startFront = front.position.z,
    startRear = rear.position.z
  const centre = (startFront + startRear) / 2
  const rest = (startFront - startRear) * 500
  const spread = (mm: number) => {
    front.position.z = centre + mm * 0.001
    rear.position.z = centre - mm * 0.001
  }
  // pinOne/TwoOffsetFromBase are defined for a 92 mm opening. Each pin
  // follows its own jaw by 16 mm as the jaws close before sensing.
  const tip = (first: boolean) =>
    root.worldToLocal((first ? front : rear).localToWorld(v(6, -10, first ? 8 : -8)))
  const pull = dock.clone().add(v(42, 0, 0))
  function exchange(action: InstrumentAction): Motion {
    const store = action === 'storePin',
      swap = action === 'rearPin'
    const from = tip(true),
      to = tip(false)
    const seat = store ? to : from
    const approach = seat.clone().add(v(0, -38, 0))
    const loose = new Vector3(pull.x, approach.y, approach.z)
    const duration = swap ? 1600 : 2150
    function at(t: number) {
      if (swap) {
        const p = mix(from, to, progress(t, 500, 1100))
        p.y -= 0.038 * (progress(t, 120, 500) - progress(t, 1100, 1480))
        return p
      }
      if (t < 480) return mix(dock, pull, progress(t, 100, 480))
      if (t < 1180) return mix(pull, loose, progress(t, 480, 1180))
      if (t < 1580) return mix(loose, approach, progress(t, 1180, 1580))
      return mix(approach, seat, progress(t, 1580, 2030))
    }
    const time = (ms: number) => (store ? duration - ms : ms)
    const turn = (t: number) => new Quaternion().slerp(upright, swap ? 1 : progress(t, 500, 1100))
    return {
      duration,
      sample(ms) {
        const t = time(ms)
        body.position.copy(at(t))
        body.quaternion.copy(turn(t))
        if (store) spread(30 + (rest - 30) * progress(ms, 700, 1400))
      },
      hands(ms) {
        const point = body.localToWorld(axis.clone().multiplyScalar(0.013))
        const along = axis.clone().transformDirection(body.matrixWorld)
        // The pin starts and ends at rest for 100–120 ms. Keep it held
        // throughout the pull and seat, including on the reverse stroke.
        const weight = progress(ms, 0, 100) * (1 - progress(ms, duration - 100, duration))
        const lead = grip(point, 'pinch', weight, 1, along, 0, 'lead', contactPhase(weight, ms < 100))
        const steady = progress(ms, 0, 190) * (1 - progress(ms, duration - 210, duration))
        // Stay clear of both moving jaws. The front edge of the fixed
        // housing is the same brace in the front, rear and return strokes.
        const brace = grip(tool.localToWorld(v(1, 42, 180)), 'support', steady, -1,
          new Vector3(0, 1, 0).transformDirection(tool.matrixWorld), 0.30,
          'brace', contactPhase(steady, ms < 190))
        const cue =
          ms < duration * 0.52
            ? marker(store ? 'returnProbe' : 'probe', point, 0.035)
            : marker(
                'place',
                root.localToWorld(
                  at(time(duration)).add(
                    axis
                      .clone()
                      .multiplyScalar(0.013)
                      .applyQuaternion(turn(time(duration))),
                  ),
                ),
                0.039,
              )
        return { grips: [lead, brace], marker: cue }
      },
      view(ms) {
        const t = time(ms)
        const target = root.localToWorld(
          at(t).add(axis.clone().multiplyScalar(0.013).applyQuaternion(turn(t))),
        )
        const offset = mix(v(148, 8, 22), v(155, 21, 36), swap ? 1 : progress(t, 470, 1180))
        return { target, offset: offset.multiplyScalar(1.72) }
      },
    }
  }
  return {
    motion(action: InstrumentAction, rig: Gantry, mount: InstrumentMount): Motion {
      if (action === 'frontPin' || action === 'rearPin' || action === 'storePin') return exchange(action)
      const first = action === 'calibrateFront'
      if (!first && action !== 'calibrateRear') throw new Error('Invalid gripper probe action')
      const initial = (front.position.z - rear.position.z) * 500
      const point = () => tip(first)
      // Compute reach for the closed jaws. Planning a shot must not move
      // the visible mechanism, even if playback is cancelled before frame 1.
      const closed = point().add(v(0, 0, (first ? 1 : -1) * (30 - initial)))
      return scanC2(machine, rig, mount, body, point, false, { closed, initial, spread, first })
    },
    dispose() {
      front.position.z = startFront
      rear.position.z = startRear
      dispose()
    },
  }
}

export function createProbeKit(machine: Machine, rig: Gantry) {
  let active: ReturnType<typeof pipetteProbe> | ReturnType<typeof gripperPin> | undefined
  return {
    motion(action: InstrumentAction, mount: InstrumentMount, part: InstrumentPart): Motion {
      const tool = [...machine.installed.values()].find((o) => o.userData.slot === mount && o.name === part)
      if (!tool) throw new Error('Missing mounted instrument for calibration')
      active ??= part === 'grip' ? gripperPin(machine, tool) : pipetteProbe(machine, tool, part)
      return active.motion(action, rig, mount)
    },
    dispose() {
      active?.dispose()
      active = undefined
    },
  }
}
