import type { PerspectiveCamera } from 'three'
import type { buildMachine } from '../flex/visual/machine'
import type { Menu } from '../ui/hudTypes'
import { benchCamera, operatorZoom, type viewController } from './camera'
import type { ActionPrompt } from '../flex/visual/manualAction'
import { handStation, workPosition, type WorkStation } from './workPositions'
import { touchStance } from './touchStance'
import type { OperatorHands } from './operatorHands'
import { screenReach } from './screenReach'

// Mechanical actions and page transitions do not wait on a camera callback.
// This observer moves the operator only when the task area changes.
export function operatorGuide(
  camera: PerspectiveCamera,
  canvas: HTMLCanvasElement,
  machine: ReturnType<typeof buildMachine>,
  view: ReturnType<typeof viewController>,
  menu: Menu,
  update: () => void,
  hands?: OperatorHands,
) {
  let station: WorkStation | undefined
  let contact: ActionPrompt | undefined
  function reach() {
    const eye = view.index >= benchCamera ? camera.clone() : camera
    if (eye !== camera) {
      eye.zoom = operatorZoom(eye.aspect)
      eye.updateProjectionMatrix()
      eye.updateMatrixWorld()
    }
    return screenReach(eye, canvas.clientWidth, canvas.clientHeight, machine.screenPoint, view.eyeHeight)
  }
  function approach(instant = false, hit?: { x: number; y: number }) {
    const result = reach()
    let destination: { eye: typeof result.eye; target: typeof result.target } = result
    if (!instant && menu.captured && hands?.enabled() && view.index < benchCamera) {
      const pose = touchStance(
        camera,
        canvas.clientWidth,
        canvas.clientHeight,
        machine.screenPoint,
        view.eyeHeight,
        result,
        hands.canReach,
        hit,
      )
      if (pose === 'here') return false
      if (!pose) return 'blocked'
      destination = pose
    } else if (result.readable) return false
    // A request to read from a distant aisle is not an invitation to
    // walk all the way around the island. Explicit view tools are separate.
    if (!instant && !view.locked && view.index < benchCamera && view.distanceTo(destination.eye) > 1.35)
      return 'far'
    station = undefined
    menu.index = 3
    menu.zones = false
    view.standAt(destination.eye, destination.target, instant, 3)
    update()
    return result.readable ? 'adjust' : true
  }
  function observe(next: WorkStation, action?: ActionPrompt) {
    if (station === next && !contact && !action) return view.travelMs
    contact = action
    view.lock(true)
    station = next
    menu.zones = false
    menu.index = -1
    const { eye, target } = action
      ? handStation(action, view.eyeHeight, next)
      : workPosition(next, camera.aspect, view.eyeHeight)
    // Keep a closely matching stance. A change of gaze alone is enough
    // for a small angular correction. Use verified sight lines otherwise.
    const close = camera.position.distanceTo(eye) < (next.startsWith('usb') ? 0.015 : 0.065)
    const aim = target.clone().sub(camera.position).normalize()
    const direction = view.controls.target.clone().sub(camera.position).normalize()
    if (!close || direction.dot(aim) < 0.998 || view.transitioning)
      view.standAt(close ? camera.position.clone() : eye, target)
    update()
    return view.travelMs
  }
  function reframe() {
    if (station && view.locked) {
      const old = station
      station = undefined
      observe(old, contact)
    } else if (view.index === 3 && menu.environment === 'lab' && !view.transitioning) approach()
  }
  function finish() {
    station = undefined
    contact = undefined
    // Stay where the operator ended the action. Only an explicit screen
    // request or a new task may initiate another move.
  }
  return {
    approach,
    cancelWalk: view.cancelGuide,
    reach,
    observe,
    reframe,
    finish,
    get station() {
      return station
    },
  }
}
export type OperatorGuide = ReturnType<typeof operatorGuide>
