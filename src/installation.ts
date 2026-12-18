import { connectInstruments } from './instruments'
import type { Scene, PerspectiveCamera } from 'three'
import { animateDeckEdit, type Installation, type InstallPose } from './flex/runtime/install'
import type { DeckEdit } from './flex/runtime/deckConfiguration'
import type { buildMachine } from './flex/visual/machine'
import { previewContext } from './flex/visual/previewDeck'
import { prepareInstallMotion } from './flex/visual/installMotion'
import type { OperatorGuide } from './world/installationCamera'
import { deckStation } from './world/workPositions'
import { manualSequence, type OperatorControls } from './manualSequence'
import { partsTransfer } from './world/partsTransfer'
import { benchOrigin } from './world/worktop'
import { previewUSB } from './world/installationUSB'
import type { Bench } from './world/bench'
import type { Command, Menu } from './ui/hud'
import { installName, type InstallOverlay } from './ui/installOverlay'
import { t } from './i18n'

type Session = {
  flow: Installation
  intent: 'install' | 'remove'
  overlay: InstallOverlay
  motions: Awaited<ReturnType<typeof prepareInstallMotion>>[]
  leg: number
  loom?: Awaited<ReturnType<Bench['previewDisconnect']>>
  plugs?: ReturnType<typeof previewUSB>
  last?: number
  settleMs?: number
}

// The application owns only one preview. The assembly and history stay untouched
// until the normal configuration commit has finished preparing every resource.
export function connectInstallation(
  scene: Scene,
  camera: PerspectiveCamera,
  guide: OperatorGuide,
  machine: ReturnType<typeof buildMachine>,
  bench: Bench,
  menu: Menu,
  actions: Command,
  operator: OperatorControls,
  showCable: () => boolean,
  update: () => void,
  invalidate: () => void,
  shadow: () => void,
  manualActions: () => boolean = () => false,
) {
  const screen = machine.screen
  const transfer = partsTransfer(scene, camera, benchOrigin, machine.manual, guide, invalidate)
  const sequence = manualSequence(
    machine.manual,
    guide,
    update,
    invalidate,
    manualActions,
    () => !!menu.installation?.paused,
    transfer,
    operator.setDoor,
  )
  const instruments = connectInstruments(
    guide,
    machine,
    menu,
    actions,
    update,
    invalidate,
    shadow,
    sequence,
    operator,
  )
  let current: Session | undefined
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  function close(job: Session) {
    if (current !== job) return
    const returnToDisplay = sequence.interactive && job.overlay.stage === 'done'
    current = undefined
    try { sequence.finish(menu.open) } finally { operator.end() }
    menu.installation = undefined
    for (const motion of job.motions) motion.dispose()
    job.loom?.dispose()
    job.plugs?.dispose()
    screen.setInstalling(false)
    if (guide.station === 'usbLeft' || guide.station === 'usbRight') {
      guide.observe(deckStation(job.overlay.slot, job.overlay.part))
    }
    guide.finish()
    if (returnToDisplay) guide.approach()
    shadow()
    update()
  }
  function failed(error: unknown) {
    console.error(error)
    if (current) close(current)
    actions.announce(t('安装未完成，已保留原配置', 'Installation interrupted. Layout unchanged.'))
  }
  function cancel() {
    if (current && current.overlay.stage !== 'done') {
      guide.cancelWalk()
      close(current)
    }
  }
  function pause() {
    if (!current || current.leg < 0 || ['choose', 'done'].includes(current.overlay.stage)) return
    current.overlay.paused = !current.overlay.paused
    current.last = undefined
    update()
    invalidate()
  }
  async function commit(job: Session) {
    try {
      const ok = await actions.commitInstallation(job.flow.finish(menu.state))
      close(job)
      if (!ok)
        actions.announce(t('未能保存安装，已恢复原配置', 'Unable to save. Previous layout restored.'))
      else if (job.intent === 'install') {
        const { part, slot } = job.overlay
        const port = part === 'magnetic' || part.startsWith('chute') ? undefined : job.flow.pose().port
        const at = part === 'cycler' ? 'A1 + B1' : slot
        actions.announce(at + ' · ' + installName(part) + (port ? ' · USB-' + port : ''))
      }
    } catch (e) {
      failed(e)
    }
  }
  function present(job: Session, pose: InstallPose) {
    if (job !== current) return
    if ((pose.step === 'choose' || pose.step === 'done') && sequence.putDown(() => present(job, pose))) return
    if (pose.step === 'done' && sequence.restoreWindow(menu.open, () => present(job, pose))) return
    const { overlay, plugs, flow } = job
    const changedLeg = pose.leg !== job.leg
    if (changedLeg) {
      // A single skip can cross several removals. Preload every leg before
      // starting so the hand-off between carriers never exposes the real deck.
      job.motions[job.leg]?.dispose()
      job.leg = pose.leg
      const { slot, part, action, accessoryOnly } = flow.legs[pose.leg]
      overlay.motionPart = part
      overlay.action = action
      overlay.accessoryOnly = accessoryOnly
      if (flow.legs.length > 1) {
        const phase =
          action === 'remove' ? t('卸下共用底板', 'Releasing plate') : t('装好配套底板', 'Fitting plate')
        overlay.plate = pose.leg + 1 + ' / ' + flow.legs.length + '   ·   ' + phase
      }
      overlay.bank = slot.endsWith('1') ? -1 : 1
    }
    const next = changedLeg || overlay.stage !== pose.step
    if (changedLeg) {
      sequence.clear()
      if (sequence.interactive && flow.legs[pose.leg].action === 'install') {
        transfer.prepare(job.motions[pose.leg].incoming())
      }
    }
    const lidMoving = overlay.part === 'cycler' && pose.step === 'tighten' && pose.progress >= 0.7
    const lidChanged = Boolean(overlay.lidMoving) !== lidMoving
    overlay.lidMoving = lidMoving
    job.motions[pose.leg].sample(pose.motion, pose.progress)
    plugs?.sample(pose)
    if (pose.step !== 'done') {
      if (pose.port) overlay.bank = pose.port > 4 ? 1 : -1
      const { slot, part } = flow.legs[pose.leg]
      const usb = pose.step === 'choose' || pose.step === 'plug'
      const station = usb
        ? overlay.bank > 0
          ? 'usbRight'
          : 'usbLeft'
        : deckStation(slot, flow.legs[pose.leg].accessoryOnly ? '' : part)
      // Sample the planned approach once. The action then has its own clock,
      // so a skipped, interrupted or unavailable view cannot block a commit.
      if (sequence.interactive) {
        const frame = usb
          ? plugs?.hands(pose, flow.legs[pose.leg].action === 'remove')
          : job.motions[pose.leg].hands(pose, flow.legs[pose.leg].action === 'remove')
        sequence.show(frame, station, changedLeg || (next && usb))
      } else if (next) {
        const travel = guide.observe(station)
        job.settleMs = reduced.matches || pose.step === 'choose' ? 0 : travel
      }
    }
    if (next || lidChanged) {
      overlay.stage = pose.step
      overlay.port = pose.port
      update()
      shadow()
      if (pose.step === 'done') void commit(job)
    }
    invalidate()
  }
  function skip() {
    if (!current || current.leg < 0 || ['choose', 'done'].includes(current.overlay.stage)) return
    sequence.skip()
    current.overlay.paused = false
    current.settleMs = 0
    present(current, current.flow.skip())
  }
  function choosePort(port: number) {
    if (!current || current.leg < 0 || !current.flow.choose(port)) return
    current.last = undefined
    present(current, reduced.matches ? current.flow.skip() : current.flow.pose())
  }
  async function start(edit: DeckEdit) {
    const { state, position, action, part } = edit
    if (
      menu.environment !== 'lab' ||
      state !== menu.state ||
      menu.installation ||
      current ||
      !operator.canStart()
    )
      return
    let owner: Session | undefined
    try {
      const flow = animateDeckEdit(edit)
      const overlay: InstallOverlay = {
        part,
        slot: position,
        action,
        stage: 'loading',
        paused: false,
        ports: flow.ports,
        bank: position.endsWith('1') ? -1 : 1,
        pick: (x, y) => job.plugs?.pick(x, y, camera),
        focus(side) {
          if (current !== job || overlay.stage !== 'choose') return
          overlay.bank = side
          guide.observe(side > 0 ? 'usbRight' : 'usbLeft')
        },
        choose: choosePort,
        skip,
        cancel,
        pause,
      }
      const job: Session = { flow, intent: action, overlay, motions: [], leg: -1 }
      operator.begin()
      current = owner = job
      if (menu.selected || menu.settingsPage || menu.tray) actions.config(null)
      menu.installation = overlay
      screen.setInstalling(true)
      update()
      for (const [index, leg] of flow.legs.entries()) {
        const motion = await prepareInstallMotion(machine, leg.slot, leg.part, previewContext(flow, index))
        if (current !== job) return motion.dispose()
        job.motions.push(motion)
      }
      const departing = flow.legs.filter(
        (leg) =>
          leg.action === 'remove' &&
          (leg.plug ||
            (leg.part.startsWith('stacker') &&
              (flow.action === 'remove' || !flow.part.startsWith('stacker')))),
      )
      if (departing.length) {
        const loom = await bench.previewDisconnect(
          menu.environment,
          menu.state,
          departing.map((l) => l.slot),
        )
        if (current !== job) return loom.dispose()
        job.loom = loom
        loom.show()
      }
      sequence.begin(reduced.matches)
      if (flow.legs.some((leg) => leg.plug)) job.plugs = previewUSB(scene, flow.ports, showCable())
      present(job, reduced.matches ? flow.skip() : flow.pose())
    } catch (e) {
      if (current === owner) failed(e)
    }
  }
  screen.bindDeck({ assembly: () => menu.state, start })
  function tick(time: number) {
    machine.manual.tick(time, !!menu.installation?.paused)
    instruments.tick(time)
    const job = current
    if (!job || job.leg < 0 || job.overlay.paused || ['choose', 'done'].includes(job.overlay.stage)) return
    const delta = job.last === undefined ? 0 : Math.min(120, Math.max(0, time - job.last))
    job.last = time
    try {
      if (sequence.held(delta)) return
      const lead = Math.min(job.settleMs ?? 0, delta)
      job.settleMs = (job.settleMs ?? 0) - lead
      if (job.settleMs > 0) invalidate()
      else present(job, job.flow.advance(delta - lead))
    } catch (err) {
      failed(err)
    }
  }
  return {
    tick,
    cancel,
    skip,
    choosePort,
    instruments,
    transfer,
    get suspendWalk() {
      // In hands-on mode the object travels with the operator. Automatic
      // playback may finish framing a paused, stationary mechanism.
      return sequence.interactive && !!menu.installation?.paused
    },
    get pose() {
      return current && current.leg >= 0 ? current.flow.pose() : undefined
    },
  }
}
