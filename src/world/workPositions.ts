import { MathUtils, Vector3 } from 'three'
import type { ActionPrompt } from '../flex/visual/manualAction.ts'

type XYZ = [number, number, number]
type XZ = [number, number]
type Station = { position: XZ; target: XYZ; stepBack?: XZ }

// Stand outside the outward sweep while retaining a two-handed reach
// to the closed lip. Shared by free exploration and guided assembly.
export const sashStandZ = 0.79

// World metres, Y up. A station defines only the floor coordinates and
// direction of gaze. Eye height is always the user's standing preference.
const stations = {
  // Looking slightly across the front keeps the gripper's side screws visible
  // alongside the pipette faces, the probe dock and the touchscreen.
  instrument: { position: [0.49, 0.82], target: [0.25, 0.346, 0.017], stepBack: [0.08, 0.275] },
  // From the left the 96-channel body no longer conceals the probe at C2.
  calibration: { position: [-0.2, 0.733], target: [0.255, 0.161, -0.044], stepBack: [0, 0.16] },
  deckLeft: { position: [0.1, 0.665], target: [0.263, 0.165, -0.028], stepBack: [0, 0.36] },
  deckCenter: { position: [0.228, 0.605], target: [0.334, 0.167, -0.021], stepBack: [0, 0.29] },
  // Looking across column 3 avoids putting the touchscreen in front of
  // the raised driver. A head-on view hides its handle behind the bezel.
  deckRight: { position: [-0.1, 0.54], target: [0.414, 0.176, -0.075] },
  // Leave room for the raised tower and approach from the left of the post.
  stacker: { position: [0.12, 1.442], target: [0.535, 0.34, -0.085] },
  // Look between the middle two sockets from either side of the machine.
  // The right sightline also clears the A4 stacker's loading door.
  usbLeft: { position: [-0.65, -0.24], target: [-0.1996, 0.0265, -0.562] },
  usbRight: { position: [1.14, -0.24], target: [0.664, 0.0265, -0.562] },
} satisfies Record<string, Station>

export type WorkStation = keyof typeof stations

export function workPosition(kind: WorkStation, aspect = 1.6, eyeY = 0.517) {
  const station: Station = stations[kind]
  const [x, z] = station.position
  const eye = new Vector3(x, eyeY, z)
  // A higher view must move farther left to see under the 96-channel head.
  if (kind === 'calibration') eye.x -= Math.max(eyeY - 0.347, 0)
  // The fixed operator lens maintains its horizontal field below 0.94.
  // On narrower windows take one short step back, keeping the aim point.
  if (station.stepBack) {
    const fraction = MathUtils.clamp((1.46 - aspect) / (1.46 - 0.94), 0, 1)
    eye.x += station.stepBack[0] * fraction
    eye.z += station.stepBack[1] * fraction
  }
  return { eye, target: new Vector3(...station.target) }
}

// Keep the eye at its configured height. The normal observation stations
// intentionally include the display, but a manual gesture needs to be
// framed at the actual point of contact. Keep clear of the window swing.
export function handStation(action: ActionPrompt, eyeY: number, station?: WorkStation) {
  const target = action.point.clone()
  const { x, z } = target
  const door = action.kind === 'open' || action.kind === 'close'
  // A Stacker enters from outside the right post. At the ordinary deck
  // stance the touchscreen and post sit between the user and its hopper.
  if (station === 'stacker' && x > 0.69 && !door && !action.id.startsWith('bench/')) {
    const eye = new Vector3(Math.max(1.12, x + 0.27), eyeY, Math.max(-0.23, z + 0.245))
    return { eye, target }
  }
  if (station === 'stacker' && action.id.endsWith('-tighten-driver')) {
    // All four fasteners belong to the same inner track. Approach from
    // inside the right post and leave the driver arm below the display.
    // A shorter reach needs up to 40 mm more over the rear sockets.
    const rear = MathUtils.smoothstep(-z, 0.15, 0.30)
    const short = 1 - MathUtils.smoothstep(eyeY, 0.347, 0.517)
    const eye = new Vector3(0.17 + 0.04 * short * rear, eyeY, Math.max(0.35 - rear * 0.025, z + 0.433))
    return { eye, target }
  }
  // The lower sash sweeps towards the viewer and then upward. Framing
  // only the closed pull would lose both hands half-way through its arc.
  if (door) {
    target.y = 0.211
    target.z = 0.35
    return { eye: new Vector3(x, eyeY, sashStandZ), target }
  }
  if (action.id.startsWith('bench/')) {
    return { eye: new Vector3(x, eyeY, Math.max(0.324, z + 0.377)), target }
  }
  // Keep the shoulders in front of the open aperture. Approaching a
  // column-1 cable head-on would put the left elbow through the post.
  if (station === 'deckLeft') {
    const eye = new Vector3(0.182, eyeY, Math.max(0.325, z + 0.382))
    return { eye, target }
  }
  // The probe travels across the aperture. Keep both the dock and the
  // receiving instrument in reach throughout the cross-body movement.
  if (station === 'instrument' &&
    (action.kind === 'probe' || action.kind === 'returnProbe' || action.id === 'place')) {
    return { eye: new Vector3(0.225, eyeY, 0.391), target }
  }
  if (station === 'instrument' && (action.kind === 'tighten' || action.kind === 'loosen')) {
    const eye = new Vector3(Math.min(0.505, x + 0.24), eyeY, Math.max(0.375, z + 0.428))
    return { eye, target }
  }
  const rear = z < -0.225
  const eye = new Vector3(
    MathUtils.clamp(x - (x > 0.39 && z < 0 ? 0.193 : 0.075), -0.12, 0.52),
    eyeY,
    Math.max(rear ? 0.325 : 0.366, z + 0.391),
  )
  return { eye, target }
}

export function deckStation(slot: string, part: string): WorkStation {
  if (part.startsWith('stacker')) return 'stacker'
  if (slot.endsWith('1')) return 'deckLeft'
  if (slot.endsWith('2')) return 'deckCenter'
  return 'deckRight'
}
