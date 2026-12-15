import * as T from 'three'
import { hexDriver } from '../flex/visual/installProps'
import type { buildMachine } from '../flex/visual/machine'
import type { ActionPrompt } from '../flex/visual/manualAction'
import type { OperatorControls } from '../manualSequence'
import { t } from '../i18n'
import type { Command, Menu, makeHud } from '../ui/hud'
import type { MouseLook } from '../ui/mouseLook'
import type { Preferences } from '../settings'
import { benchCamera, type viewController } from './camera'
import type { makeStudio } from './studio'
import type { OperatorGuide } from './installationCamera'
import type { OperatorHands } from './operatorHands'
import { bodyFrame, restArm, solveArm, type ArmTarget, type OperatorPose } from './operatorBody'
import type { PartsTransfer } from './partsTransfer'
import { sashStandZ } from './workPositions'
import {
  carryPose,
  driverPose,
  gripHand,
  reachAtBench,
  leanToContacts,
  manualGrip,
  postureDrop,
  heldPose,
  type HeldObject,
  type Station,
  type HandAction,
} from './handContact'

type Hud = ReturnType<typeof makeHud>
type Rest = 'tray' | 'pad'
type InteractionTarget = Station | 'door' | 'prompt'
type InteractionSession = {
  kind: 'open' | 'close' | 'pick' | 'place' | 'door'
  station: Station
  elapsed: number
  last?: number
}
type Options = {
  scene: T.Scene
  camera: T.PerspectiveCamera
  studio: ReturnType<typeof makeStudio>
  machine: ReturnType<typeof buildMachine>
  hands: OperatorHands
  view: ReturnType<typeof viewController>
  hud: Hud
  menu: Menu
  mouse: MouseLook
  guide: OperatorGuide
  actions: Command
  operator: OperatorControls
  preferences: Preferences
  invalidate: () => void
  update: () => void
  shadow: () => void
}
const V = T.Vector3,
  Q = T.Quaternion
const s = T.MathUtils.smoothstep
const promptText: Record<ActionPrompt['kind'], [string, string]> = {
  open: ['打开前窗', 'Open the front window'],
  close: ['合上前窗', 'Close the front window'],
  take: ['拿起部件', 'Pick up the part'],
  place: ['放入指定位置', 'Seat the part'],
  remove: ['取下部件', 'Remove the part'],
  tighten: ['固定部件', 'Fasten the part'],
  loosen: ['松开固定件', 'Release the fasteners'],
  connect: ['连接线缆', 'Connect the cable'],
  probe: ['拿取校准针', 'Pick up the calibration pin'],
  returnProbe: ['放回校准针', 'Return the calibration pin'],
}

// The driver has one visible instance. The installation preview supplies a
// transform while it is in use, never a second copy in the scene.
export function handwork(o: Options) {
  const {
    scene,
    camera,
    studio,
    machine,
    hands,
    view,
    hud,
    menu,
    mouse,
    guide,
    actions,
    invalidate,
    update,
    shadow,
  } = o
  const driver = hexDriver()
  driver.name = 'Tool drawer · hex driver'
  driver.visible = false
  scene.add(driver)
  const manual = machine.manual
  const sounds = hud.cues.sounds
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  const settings = () => o.preferences.getEffectiveSettings().general
  let location: HeldObject = 'tray',
    home: Rest = 'tray'
  let lastDrawer = studio.drawer
  let job: InteractionSession | undefined
  manual.approachingDoor = () => job?.kind === 'door'
  let focus: Station | 'screen' | undefined,
    failed = false
  let raised = false,
    lift = 0,
    roll = 0,
    tilt = 0
  let bend = 0,
    travel = 0,
    last = 0,
    lastStep: T.Vector3 | undefined
  let hold: HandAction | undefined
  let picking = false
  let borrow: { finish: () => void; park: boolean; signal: AbortSignal } | undefined
  let wasBusy = false
  let overlay: string | undefined
  let stride = 0, load = 0, padLift = 0
  let seated = false
  let holdingPose: { point: T.Vector3; rotation: T.Quaternion } | undefined
  const baseEye = new V(),
    baseRotation = new Q()
  let adjusted = false
  const holdWeight = () => menu.environment === 'lab' && menu.index < benchCamera && !menu.switching
  const atBench = () => holdWeight() && !menu.settingsPage && !menu.tray
  const busy = () => !!job || manual.busy || raised || lift > 0
  const drawer = () => studio.drawer!
  const initial = new Q()
  const promptRing = new T.Mesh(
    new T.RingGeometry(0.82, 1, 48),
    new T.MeshBasicMaterial({
      color: 0x57ffe1,
      depthWrite: false,
      transparent: true,
      opacity: 0.94,
      side: T.DoubleSide,
      toneMapped: false,
    }),
  )
  promptRing.name = 'Manual contact'
  promptRing.visible = false
  let pointed: ActionPrompt | undefined
  let acceptedAt = -Infinity
  scene.add(promptRing)
  function resetCamera() {
    if (!adjusted) return
    camera.position.copy(baseEye)
    camera.quaternion.copy(baseRotation)
    camera.updateMatrixWorld()
    adjusted = false
  }
  function modeChanged() {
    if (!holdWeight() && (job || location === 'hand' || raised || focus || lastDrawer?.openness)) {
      resetCamera()
      lastDrawer?.setOpen(0)
      if (location === 'hand') location = home
      lastDrawer?.setTool(location === 'tray' || location === 'pad' ? location : undefined)
      lastDrawer?.highlight(undefined)
      raised = picking = failed = false
      lift = bend = travel = 0
      focus = job = hold = undefined
    }
  }
  function park(place: Rest) {
    home = location = place
    raised = picking = false
    lift = bend = travel = 0
    hold = undefined
    drawer()?.setTool(place)
    shadow()
  }
  function cancel() {
    if (!job && !focus && location !== 'hand') return false
    if (borrow) {
      menu.installation?.cancel()
      return true
    }
    resetCamera()
    if (location === 'hand' || job) park(home)
    drawer()?.setOpen(0)
    raised = picking = failed = false
    focus = job = hold = undefined
    lift = bend = travel = 0
    view.halt()
    update()
    invalidate()
    return true
  }
  function look(eye: T.Vector3, target: T.Vector3) {
    resetCamera()
    view.halt()
    hands.cancelInspection()
    hud.cues.clearScreen()
    mouse.focus(false)
    guide.finish()
    menu.index = -1
    menu.zones = false
    view.standAt(eye, target)
    update()
    invalidate()
  }
  function help() {
    if (!atBench() || busy() || menu.wizard || menu.installation || view.transitioning) return
    const d = drawer()
    if (!d) return
    const target: Station =
      location === 'hand' || location === 'pad' ? 'pad' : d.openness > 0.8 ? 'tray' : 'handle'
    focus = target
    const aim = d[target]()
    const eye = target === 'pad' ? new V(-0.66, view.eyeHeight, 0.57) : new V(-1.04, view.eyeHeight, 0.82)
    if (view.distanceTo(eye) > 1.35) {
      failed = true
      invalidate()
      return
    }
    failed = false
    look(eye, aim)
  }
  function inspect() {
    if (!atBench() || location !== 'hand' || job || menu.installation || view.transitioning) return
    raised = !raised
    if (raised) {
      roll = tilt = 0
      view.halt()
      const dir = camera.getWorldDirection(new V())
      if (Math.abs(dir.y) > 0.39) {
        dir.setY(0).normalize().setY(-0.28)
        look(camera.position.clone(), camera.position.clone().add(dir))
      }
    }
    sounds.play('cloth')
    update()
    invalidate()
  }
  function rotate(x: number, y: number) {
    if (!raised || view.transitioning) return
    if (Math.abs(x) > 240 || Math.abs(y) > 240) return
    roll = T.MathUtils.clamp(roll + x * 0.004, -0.94, 0.94)
    tilt = T.MathUtils.clamp(tilt + y * 0.004, -0.58, 0.52)
    invalidate()
  }
  function match(point: T.Vector3, nx: number, ny: number, w: number, h: number) {
    const p = point.clone().project(camera)
    if (Math.abs(p.z) > 1 || Math.abs(p.x) > 1.12 || Math.abs(p.y) > 1.12) return false
    const z = -point.clone().applyMatrix4(camera.matrixWorldInverse).z
    if (z <= 0) return false
    const k = camera.projectionMatrix.elements[5] / z
    const min = 36 / Math.max(1, window.innerHeight)
    return (
      Math.hypot(((nx - p.x) * camera.aspect) / Math.max(min, w * k), (ny - p.y) / Math.max(min, h * k)) <=
      1
    )
  }
  function hit(nx: number, ny: number): InteractionTarget | undefined {
    if (!atBench() || busy() || view.transitioning || menu.installation?.paused) return
    camera.updateMatrixWorld()
    if (manual.prompt && manual.hit(nx, ny, camera)) return 'prompt'
    if ((menu.installation || menu.wizard) && !borrow) return
    const d = drawer()
    if (!d) return
    // Tools can only be selected from the front aisle. A projected handle
    // is not a hit through the closed cabinet back or the Flex body.
    if (camera.position.z > 0.14 && camera.position.x < 0.1) {
      if (
        d.openness > 0.91 &&
        location !== 'pad' &&
        match(d.tray().add(new V(-0.044, 0, 0)), nx, ny, 0.131, 0.064)
      )
        return 'tray'
      if (match(d.handle(), nx, ny, 0.15, 0.047)) return 'handle'
      if (
        (location === 'hand' || location === 'pad') &&
        match(d.pad().add(new V(-0.044, 0, 0)), nx, ny, 0.147, 0.075)
      )
        return 'pad'
    }
    if (
      !borrow &&
      !menu.installation &&
      !menu.wizard &&
      camera.position.z > 0.26 &&
      manual.hit(nx, ny, camera)
    )
      return 'door'
  }
  function start(station: Station) {
    const d = drawer()
    const pulling = station === 'handle'
    if (
      !d ||
      job ||
      raised ||
      view.transitioning ||
      (!pulling && location !== station && location !== 'hand')
    )
      return
    const aim = d[station]()
    const open = d.openness > 0.9
    const side = pulling && location === 'hand' ? 1 : -1
    const eye = new V(
      aim.x + side * 0.137,
      view.eyeHeight,
      station === 'pad' ? 0.397 : pulling && !open ? 0.483 : 0.68,
    )
    if (!borrow && view.distanceTo(eye) > 1.35) {
      failed = true
      focus = station
      invalidate()
      return
    }
    failed = false
    const kind = pulling ? (open ? 'close' : 'open') : location === 'hand' ? 'place' : 'pick'
    job = { kind, station, elapsed: 0 }
    focus = undefined
    picking = kind === 'pick'
    look(eye, aim.clone().add(new V(-0.016, 0.018, 0)))
  }
  function door() {
    if (menu.wizard || menu.installation || job || !o.operator.canStart()) return
    if (
      menu.environment !== 'lab' ||
      menu.index >= benchCamera ||
      !settings().manualActions ||
      reduce.matches
    ) {
      menu.open = !menu.open
      o.operator.setDoor(menu.open)
      shadow()
      update()
      return
    }
    const dest = new V(0.232, view.eyeHeight, sashStandZ)
    if (location === 'hand') {
      focus = 'pad'
      invalidate()
      return
    }
    if (view.distanceTo(dest) > 1.35) {
      actions.announce(t('距离太远，请走近机身正面', 'Move closer to the front of the instrument'))
      return
    }
    job = { kind: 'door', station: 'handle', elapsed: 0 }
    look(dest, new V(0.232, 0.38, 0.35))
  }
  function activate(target: InteractionTarget) {
    if (target === 'prompt') {
      if (!manual.activate()) return false
      if (promptRing.visible && !reduce.matches) acceptedAt = performance.now()
      pointed = undefined
      return true
    }
    if (borrow && (target !== focus || menu.installation?.paused)) return false
    if (target === 'door') {
      door()
      return true
    }
    if (target === 'handle' && location === 'hand' && drawer().openness > 0.1) {
      focus = 'pad'
      invalidate()
      return true
    }
    start(target)
    return true
  }
  function allowGlass() {
    if (location === 'hand') {
      focus = 'pad'
      failed = true
      invalidate()
      return false
    }
    if (job || manual.busy || raised) return false
    focus = undefined
    invalidate()
    return true
  }
  function finishJob() {
    const done = job!
    job = undefined
    bend = travel = 0
    picking = false
    hold = undefined
    resetCamera()
    if (done.kind === 'open') {
      // Keep looking into the tray when the hand lets go.
      camera.position.z += 0.32
      view.controls.target.copy(drawer().tray())
      camera.lookAt(view.controls.target)
      focus = location === 'pad' ? undefined : 'tray'
    } else if (done.kind === 'close') {
      camera.position.z -= 0.32
      view.controls.target.copy(drawer().handle())
      camera.lookAt(view.controls.target)
      focus = undefined
    } else if (done.kind === 'pick') {
      location = 'hand'
      focus = 'pad'
      if (borrow) {
        location = 'borrowed'
        focus = undefined
        borrow.finish()
        borrow = undefined
      }
    } else if (done.kind === 'place') {
      park(done.station as Rest)
      focus = !borrow && done.station === 'pad' ? 'screen' : undefined
      if (borrow?.park) {
        borrow.finish()
        borrow = undefined
      }
    } else if (done.kind === 'door') {
      menu.open = !menu.open
      o.operator.setDoor(menu.open, true)
    }
    shadow()
    update()
  }
  function play(now: number) {
    const j = job!
    if (view.transitioning || menu.installation?.paused) {
      j.last = undefined
      return
    }
    const delta = j.last === undefined ? 0 : Math.max(0, Math.min(100, now - j.last))
    const before = j.elapsed
    j.last = now
    const d = drawer()
    if (j.kind === 'door') {
      finishJob()
      return
    }
    const pulling = j.station === 'handle'
    const duration = pulling ? 1820 : 1900
    const ms = (j.elapsed = Math.min(duration, before + (reduce.matches ? duration : delta)))
    const cross = (x: number) => before < x && ms >= x
    const reach = s(ms, 205, 750),
      retreat = s(ms, 1370, 1790)
    const down = s(ms, 0, 655) * (1 - s(ms, j.station === 'tray' ? 1440 : 1200, duration))
    const close = s(ms, 642, 802) * (1 - s(ms, 1260, 1410))
    const take = j.kind === 'pick'
    bend = down * postureDrop(view.eyeHeight, j.station)
    if (pulling) {
      const slide = s(ms, 832, 1225),
        open = j.kind === 'open'
      travel = (open ? 1 : -1) * slide * 0.32
      d.setOpen(open ? slide : 1 - slide)
      if (cross(832)) sounds.play(open ? 'drawerOpen' : 'drawerClose')
      const side = location === 'hand' ? -1 : 1
      hold = { side, point: d.handle(), rotation: initial, weight: reach * (1 - retreat), curl: close }
    } else {
      // Begin lifting after the fingers wrap. During placement, keep the
      // driver in the palm until the pad takes its weight.
      const u = take ? s(ms, 845, 1540) : s(ms, 240, 1000)
      const release = take ? s(ms, 635, 805) : 1 - s(ms, 1050, 1200)
      const weight = take ? reach : 1 - s(ms, 1210, 1720)
      const point = d[j.station]()
      hold = { side: 1, point, rotation: initial, weight, curl: release }
      if (cross(take ? 845 : 1000)) {
        location = take ? 'hand' : (j.station as Rest)
        d.setTool(take ? undefined : (j.station as Rest))
        sounds.play(take ? 'pick' : 'place')
      }
      if (j.station === 'tray') {
        const slide = s(ms, 1360, 1830)
        if (cross(1360)) sounds.play('drawerClose', 0.75)
        d.setOpen(1 - slide)
      }
      travel = u
    }
    if (cross(220)) sounds.play('cloth', 0.45)
    if (ms === duration) finishJob()
    else invalidate()
  }
  function posture() {
    if (!job || view.transitioning || job.kind === 'door') return
    const pulling = job.station === 'handle'
    const d = drawer()
    const drop = settings().bendAssist && !reduce.matches ? bend : 0
    const depth = pulling ? travel : 0
    if (!drop && !depth) return
    adjusted = true
    baseEye.copy(camera.position)
    baseRotation.copy(camera.quaternion)
    camera.position.y -= drop
    camera.position.z += depth
    const aim = d[job.station]().clone()
    if (!pulling && job.station === 'tray') aim.z = 0.286
    if (pulling && job.kind === 'open') aim.lerp(d.tray(), s(job.elapsed, 1210, 1820))
    const q = baseRotation
    camera.lookAt(aim)
    camera.quaternion.slerp(q, 1 - Math.max(pulling ? s(job.elapsed, 400, 820) : 0, s(drop, 0, 0.14)))
    camera.updateMatrixWorld()
  }
  // Keep the tool in the hand from the walk back through the fastener
  // prompt. The installation takes over its exact transform at contact.
  function carryingTool() {
    return location === 'hand' || location === 'borrowed'
  }
  function pose(body: OperatorPose, targets: ArmTarget[]) {
    if (!holdWeight()) return
    body.load = load
    if (bend) {
      // Lower the shoulders with the torso. The eye stays on the unmodified
      // operator path when comfort mode disables the camera displacement.
      body.chest.y -= bend
      body.chest.addScaledVector(body.forward, 0.128 * s(bend, 0, 0.15))
      // Rest targets are relative to the shoulders. Leaving them at
      // standing height folds the unused arm back onto itself at the tray.
      const environment = { open: manual.openness > 0.05, bin: /chute/i.test(menu.state.D3?.part ?? '') }
      for (const arm of targets) {
        if (arm.phase === 'rest') Object.assign(arm, restArm(body, arm.side, environment))
      }
    }
    const d = drawer()
    if (!d) return
    const active = job && !view.transitioning && job.kind !== 'door'
    if (active && hold && job?.station === 'handle') {
      const target = targets[hold.side === 1 ? 1 : 0]
      gripHand(hold, target)
      target.style = 'drawer'
      target.contactPhase = job.elapsed < 802 ? 'approach' : job.elapsed < 1260 ? 'contact' : 'release'
    }
    // The free hand starts the slide. The damper takes over the last
    // few centimetres while the right hand keeps the tool clear.
    if (active && job?.station === 'tray') {
      const weight = s(job.elapsed, 785, 1280) * (1 - s(job.elapsed, 1420, 1650))
      const point = d.handle().add(new V(-0.085, 0.003, 0.012))
      gripHand({ side: -1, point, rotation: initial, weight, curl: 0.32 }, targets[0])
      targets[0].style = 'drawer'
    }
    const carried = carryingTool()
    if (active && hold && job && job.station !== 'handle') {
      const a = carryPose(body, camera.quaternion, 0, 0, 0)
      // The tool must clear the tray before it is rotated towards the body.
      const u = picking ? travel : 1 - travel
      const arc = hold.point.clone().lerp(a.point, u)
      arc.y += 0.17 * Math.sin(Math.PI * u)
      gripHand(
        { ...hold, point: arc, rotation: initial.clone().slerp(a.rotation, s(u, 0.16, 0.93)),
          style: job.station === 'pad' ? 'pad' : undefined },
        targets[1],
      )
      targets[1].contactPhase = picking && u === 0 ? 'approach' : !picking && u === 1 ? 'release' : 'contact'
    } else if (carried) {
      const a = carryPose(body, camera.quaternion, lift, roll, tilt)
      if (lift <= 0 && a.point.z < 0.18 && a.point.z > -0.6 && a.point.x > -0.27 && a.point.x < 0.72)
        a.point.z = 0.18
      gripHand({ ...a, side: 1, weight: 1, curl: 1 }, targets[1])
      targets[1].phase = lift > 0 ? 'inspect' : 'carry'
    }
    if (active && hold && hold.weight > 0) reachAtBench(body, targets[hold.side === 1 ? 1 : 0])
    if (!job && !borrow) {
      // Lean from the waist, without moving the eye or scaling the arm.
      // For a two-handed lift both shoulders share the same adjustment.
      const grips = manual.grips
      for (const g of grips) {
        const act = manualGrip(body, g.side, g.point, g.axis, g.style, g.twist, g.weight)
        const target = targets[g.side === 1 ? 1 : 0]
        gripHand(act, target)
        if (g.weight > 0) target.contactPhase = g.phase
        if (g.style === 'driver' && carried) target.grip = 0.96
      }
      if (grips.length) leanToContacts(body, targets)
    }
    if (carried) {
      padLift = targets[1].padLift ?? 0
      const wrist = solveArm(body, targets[1]).wrist
      holdingPose = heldPose(wrist, targets[1].rotation, targets[1].padLift)
    }
  }
  function renderDriver() {
    let transform: typeof holdingPose
    if (!holdWeight() || !drawer()) {
      driver.visible = false
      return
    }
    if (location === 'tray' || location === 'pad') {
      if (location === 'tray' && drawer().openness < 0.005) {
        driver.visible = false
        return
      }
      transform = driverPose(drawer()[location](), initial)
    } else if (manual.driverPose && (manual.grips.find(g => g.style === 'driver')?.weight ?? 1) >= 0.999)
      transform = manual.driverPose
    else if (carryingTool()) {
      const arm = hands.enabled() && hands.arms?.[1]
      transform = arm ? heldPose(arm.wrist, arm.rotation, padLift) : holdingPose
    } else transform = manual.driverPose
    driver.visible = !!transform
    if (transform) {
      driver.position.copy(transform.point)
      driver.quaternion.copy(transform.rotation)
      driver.updateMatrixWorld()
    }
  }
  function marker() {
    if (!atBench() || menu.installation?.paused || job || view.transitioning) return
    if (raised)
      return {
        key: 'inspect-tool',
        title: t('观察工具', 'Inspect tool'),
        detail: menu.captured
          ? t('移动鼠标转动手腕，K 或右键放低。', 'Move to rotate. K or right-click to lower.')
          : t('拖动查看细节，点「放低」继续。', 'Drag to rotate. Select Lower to continue.'),
        quiet: true,
      }
    const p = manual.prompt
    if (p && !manual.busy && !borrow) {
      const name = promptText[p.kind]
      return {
        key: 'manual:' + p.id,
        title: p.id.includes('bench/store/')
          ? t('放到工作台暂存区', 'Set down on the workbench')
          : p.id.includes('bench/take/')
            ? t('从工作台拿取部件', 'Pick up from the bench')
            : t(...name),
        detail: settings().objectHighlights
          ? t('点选标记位置继续。', 'Select the marked position to continue.')
          : t('点选对应部件继续。', 'Select the part to continue.'),
        point: p.point,
      }
    }
    if (!focus || ((menu.wizard || menu.installation) && !borrow)) return
    const key = 'tools:' + focus
    if (focus === 'screen')
      return {
        key,
        title: t('工具已就位', 'Tool ready'),
        detail: menu.captured
          ? t('走向右侧触摸屏，或按 4 靠近。', 'Walk to the screen on the right, or press 4 to approach.')
          : t(
              '点「去触屏」靠近，再点按屏幕继续。',
              'Select Display to approach, then tap the touchscreen.',
            ),
        point: machine.screenPoint(512, 300),
      }
    const point = drawer()[focus]()
    if (failed && Math.hypot(camera.position.x - point.x, camera.position.z - point.z) > 1.38)
      return {
        key: key + ':far',
        point,
        blocked: true,
        title: t('距离太远', 'Too far away'),
        detail:
          focus === 'pad'
            ? t('请走近台面上的工具垫。', 'Move closer to the tool mat.')
            : t('走近工作台左侧的工具抽屉。', 'Walk to the drawer at the left end of the bench.'),
      }
    if (focus === 'handle')
      return {
        key,
        point,
        title: t('打开工具抽屉', 'Open the tool drawer'),
        detail: t('点按左侧上层抽屉拉手。', 'Select the top-left drawer handle.'),
      }
    if (location === 'hand' && focus === 'tray')
      return {
        key,
        point,
        title: t('放回抽屉', 'Return the driver'),
        detail: t('点按抽屉内的工具槽放回。', 'Select the recess in the open drawer.'),
      }
    if (location === 'hand')
      return {
        key,
        point,
        title: t('放好螺丝刀', 'Set down the driver'),
        detail: borrow?.park
          ? t('点按工具垫，腾出双手。', 'Select the mat to free both hands.')
          : menu.captured
          ? t('K 观察，向右转，点按台面工具垫。', 'K to inspect. Turn right and select the mat.')
          : t(
              '点「观察」查看，或点右侧的工具垫放下。',
              'Inspect the tool or select the mat to your right.',
            ),
      }
    return {
      key,
      point,
      title: t('拿起螺丝刀', 'Pick up the driver'),
      detail: t('点按红黑色手柄。', 'Select the red and black handle.'),
    }
  }
  // The cursor and the centred reticle use exactly the same hit area.
  // No idle pulse. Invalidate only when crossing the target boundary.
  function hover(next: boolean) {
    const current = next ? manual.prompt : undefined
    if (current === pointed) return
    pointed = current
    invalidate()
  }
  function hint(now: number) {
    const d = drawer()
    const item = marker()
    hud.cues.setInteraction(item)
    const highlights = settings().objectHighlights
    d?.highlight(
      atBench() && highlights && !job && focus && focus !== 'screen' && !raised ? focus : undefined,
    )
    const target = manual.prompt
    promptRing.visible = false
    if (target && item && highlights && !borrow && !view.transitioning) {
      const active = menu.captured && !menu.cursor ? manual.hit(0, 0, camera) : target === pointed
      const distance = target.point.distanceTo(camera.position)
      promptRing.position.copy(target.point).lerp(camera.position, Math.min(0.25, 0.04 / distance))
      promptRing.material.color.setHex(active ? 0xffffff : 0x57ffe1)
      promptRing.material.opacity = active ? 1 : 0.89
      promptRing.scale.setScalar(T.MathUtils.clamp((active ? 0.022 : 0.027) * distance, 0.01, 0.035))
      promptRing.quaternion.copy(camera.quaternion)
      promptRing.visible = true
      acceptedAt = -Infinity
    } else if (highlights && !reduce.matches && !menu.installation?.paused && !view.transitioning &&
        now - acceptedAt < 125 && menu.installation) {
      promptRing.material.opacity = 1 - s(now - acceptedAt, 0, 125)
      promptRing.visible = true
      invalidate()
    } else {
      acceptedAt = -Infinity
      pointed = undefined
    }
    hud.setReturnToScreen(focus === 'screen' && location === 'pad' && !job)
    hud.setInspect(location === 'hand' && !job && !menu.installation ? inspect : undefined, raised)
  }
  function tick(now: number, transfer: PartsTransfer) {
    const delta = Math.max(0, Math.min(now - last, 100))
    last = now
    modeChanged()
    if (!holdWeight() || !drawer()) {
      promptRing.visible = driver.visible = false
      hud.setInspect(undefined, false)
      hud.setReturnToScreen(false)
      hud.cues.setInteraction(undefined)
      lastStep = undefined
      overlay = undefined
      load = stride = 0
      seated = false
      return
    }
    lastDrawer = drawer()
    const distance = lastStep
      ? Math.hypot(camera.position.x - lastStep.x, camera.position.z - lastStep.z)
      : 0
    const paused = !!menu.installation?.paused
    const step = paused || distance > 0.32 ? 0 : distance
    sounds.walk(step, view.fast)
    // Read the post-collision position before the optional workbench lean.
    stride += step
    if (!paused) transfer.syncPose(undefined, stride)
    load = transfer.state?.load ?? 0
    ;(lastStep ??= new V()).copy(camera.position)
    if (job) play(now)
    if ((raised || lift > 0) && !view.transitioning) {
      const to = raised ? 1 : 0
      if (lift !== to) {
        lift = reduce.matches ? to : T.MathUtils.clamp(lift + ((raised ? 1 : -1) * delta) / 365, 0, 1)
        if (!lift && !raised) update()
        invalidate()
      }
    }
    const next = manual.grips.find(g =>
      g.role !== 'brace' && g.weight >= 0.999 && (!g.phase || g.phase === 'contact'))?.style
    if (next !== overlay && next) {
      if (next === 'driver') sounds.play('tool')
      else if (next === 'plug') sounds.play('connect')
      else if (next === 'handle') sounds.play(manual.opening ? 'windowOpen' : 'windowClose')
      else sounds.play('pick', 0.7)
    }
    overlay = next
    const settling = transfer.state?.phase === 'settle' && transfer.state.leaving
    if (!seated && settling) sounds.play('place')
    seated = settling
    if (focus === 'screen' && (menu.index === 3 || menu.installation || menu.wizard)) focus = undefined
    if (wasBusy !== busy()) {
      wasBusy = busy()
      update()
    }
    posture()
    hint(now)
    if (!hands.enabled() && carryingTool()) {
      const gaze = camera.getWorldDirection(new V())
      const body = bodyFrame(camera.position, gaze, Math.atan2(-gaze.x, -gaze.z), view.eyeHeight)
      // Keep the same path through the tray and onto the mat even with
      // the operator mesh hidden. The inactive wrist is ignored here.
      const idle = (side: -1 | 1): ArmTarget => ({
        side,
        rotation: new Q(),
        wrist: body.chest.clone(),
        phase: 'rest',
        pointing: 0,
      })
      pose(body, [idle(-1), idle(1)])
    }
  }
  function transferTool(signal: AbortSignal, putDown: boolean) {
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted || !drawer()) return reject(new Error('No drawer available'))
      resetCamera()
      const d = drawer()
      const end = () => {
        signal.removeEventListener('abort', abort)
        resolve()
      }
      const abort = () => {
        if (borrow?.signal !== signal) return
        borrow = job = focus = undefined
        resetCamera()
        d.setOpen(0)
        park(home)
        view.cancelGuide()
        reject(new Error('Cancelled'))
      }
      signal.addEventListener('abort', abort, { once: true })
      borrow = { finish: end, signal, park: putDown }
      if (putDown) {
        location = 'hand'
        focus = 'pad'
        look(new V(-0.66, view.eyeHeight, 0.57), d.pad())
        return
      }
      if (location === 'hand') {
        location = 'borrowed'
        borrow = undefined
        end()
        return
      }
      if (location === 'pad') {
        focus = 'pad'
        look(new V(-0.66, view.eyeHeight, 0.57), d.pad())
      } else {
        focus = d.openness > 0.95 ? 'tray' : 'handle'
        look(new V(-1.26, view.eyeHeight, 0.775), d[focus]())
      }
    })
  }
  manual.borrow = (signal) => transferTool(signal, false)
  manual.park = (signal) => transferTool(signal, true)
  manual.release = () => {
    if (location === 'borrowed') {
      park('pad')
      sounds.play('place')
    }
  }
  hands.setAction(pose)
  view.setClearance(() => (drawer()?.openness ? drawer().clearance : undefined))
  hud.setTools(help)
  return {
    tick,
    renderDriver,
    resetCamera,
    hit,
    hover,
    activate,
    help,
    inspect,
    rotate,
    cancel,
    allowGlass,
    door,
    modeChanged,
    driver,
    get busy() {
      return busy()
    },
    get inspecting() {
      return raised
    },
    get carrying() {
      return location === 'hand'
    },
    get state() {
      return {
        location,
        home,
        focus,
        raised,
        roll,
        tilt,
        lift,
        bend,
        job: job?.kind,
        borrow: !!borrow,
        open: drawer()?.openness,
      }
    },
  }
}
export type Handwork = ReturnType<typeof handwork>
