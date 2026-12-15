import * as T from 'three'
import type { ArmTarget } from './operatorBody.ts'

type Side = 'left' | 'right'
type Joint = [curl: number, spread: number]
type Ring = [z: number, xRadius: number, yRadius: number]
type Phase = NonNullable<ArmTarget['contactPhase']>
type GripContext = Pick<ArmTarget, 'style' | 'contactPhase' | 'padLift' | 'weight'>

// Wrist-space directions in degrees, from the knuckle to the tip. The
// thumb has its own opposition arc. The other fingers turn at the base
// and flex in a single plane, without sideways motion at the end joints.
type Direction = [base: number, middle: number, tip: number, spread: number, midSpread?: number, tipSpread?: number]
type Shape = [thumb: Direction, index: Direction, middle: Direction, ring: Direction, pinky: Direction]
const shapes = {
  // The driver widens towards the little finger. Stop each pad at its
  // own radius rather than folding the tips through the handle.
  driver: [[61, 8, -12, 14, 82, 84], [65, 149, 219, 2], [78, 140, 191, 0], [66, 139, 195, 1], [37, 122, 182, 5]],
  // Let go from underneath before the driver reaches its mat. Key the
  // transition to the actual handle offset (14, 26 and 34 mm below the
  // carrying grip), so it can be reversed or stopped anywhere.
  unwrap: [[66, 9, -14, 12, 84, 90], [44, 126, 187, 2], [78, 138, 175, 0], [56, 125, 177, 1], [36, 116, 149, 5]],
  lower: [[60, 16, -14, 12, 85, 95], [42, 112, 179, 2], [50, 123, 156, 0], [54, 107, 157, 1], [32, 100, 140, 5]],
  mat: [[66, 23, -9, 7, 80, 91], [48, 110, 184, 2], [53, 109, 167, 0], [42, 112, 147, 1], [35, 104, 155, 5]],
  ready: [[59, 11, -12, 9, 86, 90], [27, 79, 109, 2], [32, 87, 126, 0], [32, 91, 129, 1], [31, 96, 139, 5]],
  // Only the middle pair hook through the narrow caddy ears.
  bar: [[62, 6, -12, 15, 82, 85], [47, 118, 163, 2], [77, 141, 197, 0], [68, 140, 195, 1], [40, 104, 148, 2]],
  handle: [[59, 14, -12, 14, 75, 89], [61, 136, 190, 2], [69, 141, 196, 0], [62, 134, 188, 1], [52, 125, 177, 2]],
  drawer: [[61, 14, -12, 6, 72, 95], [48, 134, 184, 2], [56, 145, 200, 0], [54, 137, 189, 1], [46, 117, 158, 2]],
  support: [[43, 18, 4, -20, 4, 12], [33, 80, 107, 1], [37, 89, 120, 0], [39, 94, 124, 1], [41, 98, 132, 2]],
  // Both precision grips share the same anchor. Leave a wider gap for
  // the connector than the probe and clear the middle finger behind it.
  pinch: [[38, 20, 8, -12, 10, 13], [23, 77, 135, 0, 2, 2], [45, 114, 159, 1], [51, 130, 170, 2], [57, 135, 176, 3]],
  plug: [[48, 25, 14, -12, 10, 13], [19, 71, 128, 0, 2, 2], [40, 106, 152, 1], [47, 124, 165, 2], [52, 129, 172, 3]],
} satisfies Record<string, Shape>
type Hold = keyof typeof shapes
const holds = Object.keys(shapes) as Hold[]

function gripShape(style: string | undefined, pinch: boolean, wrapped: boolean): Hold {
  if (style && Object.hasOwn(shapes, style)) return style as Hold
  if (pinch) return 'pinch'
  if (wrapped || style === 'pad') return 'driver'
  return style ? 'support' : 'driver'
}

// Per-digit lead times, as fractions of the hand's curl track. Release
// unhooks the tips before the knuckles straighten. Work only in action
// progress so pausing, scrubbing and holding do not accumulate motion.
const wrapOrder = [0.12, 0.08, 0, 0.025, 0.055]
const precisionOrder = [0.04, 0, 0.07, 0.09, 0.12]
const pointOrder = [0.06, 0, 0.02, 0.05, 0.08]
function flex(hold: Hold, digit: number, link: number, amount: number, phase: Phase) {
  const precision = hold === 'pinch' || hold === 'plug'
  if (digit === 0 && !precision && hold !== 'support') {
    // Oppose the thumb before the middle and ring fingers curl across
    // its path. The same path keeps it clear when unfolding.
    const delay = 0.06 * link
    return T.MathUtils.smoothstep(amount, delay, 0.64 + delay)
  }
  const order = precision ? precisionOrder : wrapOrder
  const delay = order[digit] + link * (phase === 'release' ? 0.055 : 0.035)
  const stop = 0.81 + delay * (phase === 'release' ? 0.6 : 0.72)
  return T.MathUtils.smoothstep(amount, delay, stop)
}

// One continuous oval profile in millimetres, centred on the wrist. The
// first rings sit inside the closed wrist of the source mesh. The raised
// glove bead overlaps the gathered end of the coat.
function cuff(name: string, material: T.Material, rings: Ring[]) {
  const n = 48
  const vertices: number[] = []
  const faces: number[] = []
  for (const [i, [z, rx, ry]] of rings.entries()) {
    for (let j = 0; j < n; j++) {
      const a = (j / n) * 2 * Math.PI
      vertices.push(Math.cos(a) * rx, Math.sin(a) * ry, z)
      if (!i) continue
      const p = (i - 1) * n + j
      const q = (i - 1) * n + ((j + 1) % n)
      faces.push(p, q, p + n, q, q + n, p + n)
    }
  }
  const last = (rings.length - 1) * n
  for (let j = 1; j < n - 1; j++) faces.push(0, j + 1, j, last, last + j, last + j + 1)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(faces)
  geometry.scale(0.001, 0.001, 0.001)
  geometry.computeVertexNormals()
  const mesh = new T.Mesh(geometry, material)
  mesh.name = name
  return mesh
}

function gloveEdge(root: T.Group, nitrile: T.Material) {
  root.add(
    cuff('Nitrile cuff', nitrile, [
      [-7, 21, 15],
      [1, 26, 19],
      [6, 27.8, 20.7],
      [13, 28.4, 21.3],
      [17, 29.3, 22.6],
      [20, 28.9, 22.1],
      [23, 30.1, 23.1],
      [33, 32.4, 25.7],
      [35, 32.8, 26.3],
      [36, 34.2, 27.6],
      [38, 34.3, 27.7],
      [39.5, 33, 26],
      [40, 28, 20],
    ]),
  )
}

// Take ownership of a freshly decoded generic-hand GLB. Its XR joints
// are siblings with absolute rest transforms, ordered differently per side.
export function handRig(model: T.Group, side: Side) {
  const mesh = model.getObjectByProperty('isSkinnedMesh', true) as T.SkinnedMesh | undefined
  if (!mesh) throw new Error('Missing hand skin')
  const bone = (name: string) => {
    const found = mesh.skeleton.getBoneByName(name)
    if (!found) throw new Error('Missing hand joint ' + name)
    return found
  }
  const root = new T.Group()
  root.name = side + ' hand'
  const sign = side === 'right' ? 1 : -1
  // Convert the mirrored assets by proper rotations, never a negative
  // scale. -Z points to the screen, +Y is the back of either hand.
  model.quaternion.setFromRotationMatrix(
    new T.Matrix4().makeBasis(new T.Vector3(0, sign, 0), new T.Vector3(0, 0, 1), new T.Vector3(sign, 0, 0)),
  )
  const carpal = bone('wrist')
  model.position.sub(carpal.getWorldPosition(new T.Vector3()))
  root.add(model)
  root.updateMatrixWorld(true)
  const wrist = carpal.getWorldPosition(new T.Vector3())
  const nitrile = new T.MeshStandardMaterial({ color: 0x549fd0, roughness: 0.54 })
  nitrile.name = 'Blue nitrile'
  mesh.material = nitrile
  mesh.frustumCulled = false
  gloveEdge(root, nitrile)

  const joints: {
    bone: T.Bone
    digit: number
    link: number
    relaxed: T.Quaternion
    pointed: T.Quaternion
    targets: Record<Hold, T.Quaternion>
  }[] = []
  // Keep collision samples in the wrist frame. They follow the very same
  // articulated phalanges as the skin, including intermediate curl poses.
  const fingers: { joint: T.Bone; centre: T.Vector3; radius: number }[] = []
  function chain(name: string, rest: Joint[], point: Joint[]) {
    const thumb = name === 'thumb'
    const names = thumb
      ? ['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip']
      : ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']
    const links = names.map((part) => bone(name + '-' + part))
    // attach() preserves the bind transforms, including the individual
    // rolls. The long metacarpals remain attached to the palm.
    links.forEach((link, i) => (links[i - 1] ?? carpal).attach(link))
    if (!thumb) links.shift()
    for (const [i, joint] of links.entries()) {
      const radius = (thumb ? 0.012 : name === 'pinky-finger' ? 0.009 : 0.0105) - i * 0.0012
      fingers.push({ joint, centre: new T.Vector3(), radius })
    }
    const digit = joints.length / 3
    let parentRest = links[0].parent!.getWorldQuaternion(new T.Quaternion())
    let parentPoint = parentRest
    const parents = new Map(holds.map((hold) => [hold, parentRest]))
    for (let i = 0; i < links.length - 1; i++) {
      const b = links[i]
      const axis = links[i + 1]
        .getWorldPosition(new T.Vector3())
        .sub(b.getWorldPosition(new T.Vector3()))
        .normalize()
      const neutral = new T.Quaternion().setFromEuler(
        new T.Euler(Math.asin(axis.y), Math.atan2(-axis.x, -axis.z), 0, 'YXZ'),
      )
      const roll = neutral.invert().multiply(b.getWorldQuaternion(new T.Quaternion()))
      const angle = ([curl, spread]: Joint) =>
        new T.Quaternion()
          .setFromEuler(
            new T.Euler(-T.MathUtils.degToRad(curl), -sign * T.MathUtils.degToRad(spread), 0, 'YXZ'),
          )
          .multiply(roll)
      const relaxed = angle(rest[i])
      const pointed = angle(point[i])
      const targets = {} as Record<Hold, T.Quaternion>
      for (const hold of holds) {
        const direction = shapes[hold][digit]
        const absolute = angle([direction[i], direction[i + 3] ?? direction[3]])
        targets[hold] = parents.get(hold)!.clone().invert().multiply(absolute)
        parents.set(hold, absolute)
      }
      joints.push({
        bone: b,
        digit,
        link: i,
        relaxed: parentRest.clone().invert().multiply(relaxed),
        pointed: parentPoint.clone().invert().multiply(pointed),
        targets,
      })
      parentRest = relaxed
      parentPoint = pointed
    }
  }
  // Absolute segment directions in the palm frame, in degrees. Flexion
  // increases towards the little finger. Interpolate relative joint
  // rotations so that the distal links stay attached during the gesture.
  chain(
    'thumb',
    [
      [35, -24],
      [27, -14],
      [13, -8],
    ],
    [
      [39, -18],
      [33, -9],
      [12, 6],
    ],
  )
  chain(
    'index-finger',
    [
      [29, 2],
      [65, 3],
      [89, 3],
    ],
    [
      [0, 0],
      [0, 0],
      [0, 0],
    ],
  )
  chain(
    'middle-finger',
    [
      [34, 0],
      [77, 0],
      [104, 0],
    ],
    [
      [55, 3],
      [131, 3],
      [169, 3],
    ],
  )
  chain(
    'ring-finger',
    [
      [36, -1],
      [85, -1],
      [115, -1],
    ],
    [
      [60, 6],
      [132, 6],
      [171, 6],
    ],
  )
  chain(
    'pinky-finger',
    [
      [38, -1],
      [93, -3],
      [126, -5],
    ],
    [
      [65, 9],
      [144, 9],
      [180, 9],
    ],
  )

  const tip = new T.Vector3()
  const meshToRoot = mesh.matrixWorld.clone()
  const toHand = new T.Matrix4()
  const onPad = new T.Quaternion()
  // Make room for the wide end of the handle at the heel of the palm.
  // Rotate the fifth metacarpal around the wrist's transverse axis so
  // both the skin and the collision samples follow the same small give.
  const fifth = bone('pinky-finger-metacarpal')
  const neutral = fifth.quaternion.clone()
  const across = new T.Vector3(1, 0, 0).applyQuaternion(carpal.getWorldQuaternion(new T.Quaternion()).invert())
  const relief = T.MathUtils.degToRad(5)
  let lastPointing = -1, lastAmount = -1, lastHold: Hold | undefined, lastPhase: Phase | undefined
  let lastLift = -1, lastReady = -1
  let contact = -1
  const pose = (pointing: number, grip = 0, pinch = false, wrapped = false, context?: GripContext) => {
    const phase = context?.contactPhase ?? 'approach'
    const t = T.MathUtils.clamp(pointing, 0, 1)
    const hold = gripShape(context?.style, pinch, wrapped)
    const lift = T.MathUtils.clamp((context?.padLift ?? 0) * 1000, 0, 34)
    const ready = T.MathUtils.smoothstep(context?.weight ?? 1, 0.1, 0.8) * lift / 34
    const amount = T.MathUtils.clamp(hold === 'support' ? grip / 0.61 : grip, 0, 1)
    const changed = t !== lastPointing || amount !== lastAmount || hold !== lastHold ||
      phase !== lastPhase || lift !== lastLift || ready !== lastReady
    if (changed) {
      const pressure = hold === 'driver'
        ? T.MathUtils.smoothstep(amount, 0.25, 0.9) * (1 - T.MathUtils.smoothstep(lift, 0, 10))
        : 0
      fifth.quaternion.setFromAxisAngle(across, pressure * relief).multiply(neutral)
      for (const j of joints) {
        // Preserve the index skin trajectory used by screen IK. The
        // other fingers tuck in independently behind the pointing pad.
        const point = j.digit === 1 ? t : T.MathUtils.smoothstep(t, pointOrder[j.digit] + j.link * 0.03, 0.97)
        j.bone.quaternion.slerpQuaternions(j.relaxed, j.pointed, point)
        const q = j.targets
        // Oppose the thumb while the palm is still above the handle,
        // so it never sweeps across the shaft on opening or closing.
        if (ready > 0) j.bone.quaternion.slerp(q.ready, ready)
        if (amount === 0) continue
        let target = q[hold]
        if (lift > 0 && hold === 'driver') {
          if (lift < 14) target = onPad.slerpQuaternions(q.driver, q.unwrap, lift / 14)
          else if (lift < 26) target = onPad.slerpQuaternions(q.unwrap, q.lower, (lift - 14) / 12)
          else target = onPad.slerpQuaternions(q.lower, q.mat, (lift - 26) / 8)
        }
        j.bone.quaternion.slerp(target, flex(hold, j.digit, j.link, amount, phase))
      }
    }
    root.updateMatrixWorld(true)
    if (changed) {
      toHand.copy(root.matrixWorld).invert()
      for (const { joint, centre } of fingers)
        centre.setFromMatrixPosition(joint.matrixWorld).applyMatrix4(toHand)
      lastPointing = t
      lastAmount = amount
      lastHold = hold
      lastPhase = phase
      lastLift = lift
      lastReady = ready
    }
    if (contact >= 0) mesh.getVertexPosition(contact, tip).applyMatrix4(meshToRoot)
  }
  // The XR tip joint is inside the finger. Find the actual leading vertex
  // at contact once, then track that same skin point throughout the motion.
  pose(1)
  const distal = mesh.skeleton.bones.indexOf(bone('index-finger-phalanx-distal'))
  const { skinIndex, skinWeight } = mesh.geometry.attributes
  const sample = new T.Vector3()
  for (let i = 0; i < skinIndex.count; i++) {
    for (let k = 0; k < 4; k++) {
      if (skinIndex.getComponent(i, k) !== distal || skinWeight.getComponent(i, k) < 0.5) continue
      mesh.getVertexPosition(i, sample).applyMatrix4(meshToRoot)
      if (contact < 0 || sample.z < tip.z) {
        contact = i
        tip.copy(sample)
      }
    }
  }
  if (contact < 0) throw new Error('Missing index fingertip skin')
  pose(0)
  return { root, pose, tip, wrist, fingers }
}
