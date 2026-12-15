import * as T from 'three'

type Side = 'left' | 'right'
type Joint = [curl: number, spread: number]
type Ring = [z: number, xRadius: number, yRadius: number]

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

  // Absolute phalanx angles, as for the existing pointing pose. A handle
  // passes across the palm, a pinch closes thumb and index at the tip.
  const holds: Record<string, [Joint[], Joint[]]> = {
    thumb: [
      [
        [60, -6],
        [21, 47],
        [-12, 58],
      ],
      [
        [47, -6],
        [17, 17],
        [4, 20],
      ],
    ],
    'index-finger': [
      [
        [65, 2],
        [145, 2],
        [210, 2],
      ],
      [
        [25, 0],
        [79, 2],
        [143, 2],
      ],
    ],
    'middle-finger': [
      [
        [71, 0],
        [151, 0],
        [215, 0],
      ],
      [
        [49, 0],
        [125, 0],
        [171, 0],
      ],
    ],
    'ring-finger': [
      [
        [73, 1],
        [158, 1],
        [219, 1],
      ],
      [
        [54, 2],
        [134, 1],
        [177, 1],
      ],
    ],
    'pinky-finger': [
      [
        [63, 2],
        [146, 1],
        [203, 0],
      ],
      [
        [62, 3],
        [138, 2],
        [182, 2],
      ],
    ],
  }
  const joints: {
    bone: T.Bone
    relaxed: T.Quaternion
    pointed: T.Quaternion
    closed: T.Quaternion
    wrapped: T.Quaternion
    pinched: T.Quaternion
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
    // rolls. Keep the four long metacarpals stationary in the palm.
    links.forEach((link, i) => (links[i - 1] ?? carpal).attach(link))
    if (!thumb) links.shift()
    for (const [i, joint] of links.entries()) {
      const radius = (thumb ? 0.012 : name === 'pinky-finger' ? 0.009 : 0.0105) - i * 0.0012
      fingers.push({ joint, centre: new T.Vector3(), radius })
    }
    let parentRest = links[0].parent!.getWorldQuaternion(new T.Quaternion())
    let parentPoint = parentRest,
      parentClosed = parentRest,
      parentWrapped = parentRest,
      parentPinched = parentRest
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
      const closed = angle(holds[name][0][i]),
        pinched = angle(holds[name][1][i])
      // For a round tool, close the distal joints a little further than
      // the ordinary support pose. Keep the knuckle spacing unchanged.
      const [curl, spread] = holds[name][0][i]
      const wrapped = angle([curl + (thumb ? -4 : [5, 10, 21][i]), spread])
      joints.push({
        bone: b,
        relaxed: parentRest.clone().invert().multiply(relaxed),
        pointed: parentPoint.clone().invert().multiply(pointed),
        closed: parentClosed.clone().invert().multiply(closed),
        wrapped: parentWrapped.clone().invert().multiply(wrapped),
        pinched: parentPinched.clone().invert().multiply(pinched),
      })
      parentRest = relaxed
      parentPoint = pointed
      parentClosed = closed
      parentWrapped = wrapped
      parentPinched = pinched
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
  let lastPointing = -1, lastGrip = -1, lastPinch = false, lastWrapped = false
  let contact = -1
  const pose = (pointing: number, grip = 0, pinch = false, wrapped = false) => {
    const t = T.MathUtils.clamp(pointing, 0, 1)
    for (const j of joints) {
      j.bone.quaternion.slerpQuaternions(j.relaxed, j.pointed, t)
      if (grip > 0)
        j.bone.quaternion.slerp(pinch ? j.pinched : wrapped ? j.wrapped : j.closed, Math.min(1, grip))
    }
    root.updateMatrixWorld(true)
    if (t !== lastPointing || grip !== lastGrip || pinch !== lastPinch || wrapped !== lastWrapped) {
      toHand.copy(root.matrixWorld).invert()
      for (const { joint, centre } of fingers)
        centre.setFromMatrixPosition(joint.matrixWorld).applyMatrix4(toHand)
      lastPointing = t
      lastGrip = grip
      lastPinch = pinch
      lastWrapped = wrapped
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
