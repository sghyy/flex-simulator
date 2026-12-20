import { Euler, MathUtils, Quaternion, Vector3 } from 'three'

// The sensor frame is Z-up, with +Z out of the display. A Three camera
// looks through the back of the phone, along -Z, in a Y-up world.
// https://www.w3.org/TR/orientation-event/ (intrinsic Z-X'-Y'' rotations)
// Same basis as Three's DeviceOrientationControls, here using W3C angles directly.
// https://github.com/mrdoob/three.js/blob/r133/examples/jsm/controls/DeviceOrientationControls.js
const yAxis = new Vector3(0, 1, 0)
const zAxis = new Vector3(0, 0, 1)
const toWorld = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2)

export function phonePose() {
  const angles = new Euler()
  const screen = new Quaternion()
  const raw = new Quaternion()
  const correction = new Quaternion()
  const axis = new Vector3()
  const next = new Quaternion()
  const orientation = new Quaternion()
  let sampled = false

  function publish() {
    next.multiplyQuaternions(correction, raw)
    // q and -q represent the same pose. Keep consecutive samples in the
    // same hemisphere when alpha wraps or the browser changes Euler branch.
    if (orientation.dot(next) < 0) orientation.set(-next.x, -next.y, -next.z, -next.w)
    else orientation.copy(next)
  }

  function recenter() {
    if (!sampled) return
    // Only reset yaw. Near the vertical the view ray has no reliable
    // horizontal heading, so align the phone's screen-right edge instead.
    axis.set(0, 0, -1).applyQuaternion(raw)
    let yaw = Math.atan2(axis.x, -axis.z)
    if (Math.hypot(axis.x, axis.z) < 0.05) {
      axis.set(1, 0, 0).applyQuaternion(raw)
      yaw = Math.atan2(axis.z, axis.x)
    }
    correction.setFromAxisAngle(yAxis, yaw)
    publish()
  }

  function push(alpha: number, beta: number, gamma: number, screenAngle: number) {
    if (!Number.isFinite(alpha) || !Number.isFinite(beta) ||
        !Number.isFinite(gamma) || !Number.isFinite(screenAngle)) return
    const rad = MathUtils.DEG2RAD
    angles.set(beta * rad, gamma * rad, alpha * rad, 'ZXY')
    screen.setFromAxisAngle(zAxis, -screenAngle * rad)
    raw.setFromEuler(angles).premultiply(toWorld).multiply(screen)
    if (sampled) publish()
    else {
      sampled = true
      recenter()
    }
  }

  return { orientation, push, recenter } as const
}
