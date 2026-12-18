import type { Group } from 'three'
import type { buildMachine } from './flex/visual/machine'
import type { Motion } from './flex/visual/instrumentMotion'
import { atServicePosition, createGantry } from './flex/visual/gantry'
import { createProbeKit } from './flex/visual/probeMotion'
import { carriageMotion, plateMotion, temporaryChute, toolMotion } from './flex/visual/toolMotion'
import {
  instrumentAt,
  instrumentChange,
  selectableTools,
  type InstrumentMount,
  type InstrumentAction,
  type InstrumentPart,
} from './flex/runtime/instruments'
import { heads, hardware } from './flex/runtime/assembly'
import type { Command, Menu } from './ui/hud'
import type { InstrumentOverlay } from './ui/instrumentOverlay'
import type { ManualSequence, OperatorControls } from './manualSequence'
import type { OperatorGuide } from './world/installationCamera'

// One display action may include several mechanical motions. Only the wizard
// advances pages. The camera and the transport controls just observe the clock.
type Playback = {
  motion: Motion
  elapsed: number
  settleMs: number
  station: Parameters<OperatorGuide['observe']>[0]
  last?: number
  finish: () => void
  fail: (e: unknown) => void
}
const abort = () => new DOMException('Wizard closed', 'AbortError')

export function connectInstruments(
  guide: OperatorGuide,
  machine: ReturnType<typeof buildMachine>,
  menu: Menu,
  actions: Command,
  update: () => void,
  invalidate: () => void,
  shadow: () => void,
  sequence: ManualSequence,
  operator: OperatorControls,
) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const screen = machine.screen
  let session: ReturnType<typeof createSession> | undefined
  let overlay: InstrumentOverlay | undefined
  let current: Playback | undefined
  let cancelPending: (() => void) | undefined
  let choose: ((part: InstrumentPart) => void) | undefined
  function createSession() {
    const rig = createGantry(machine)
    rig.apply(operator.maintenanceStart())
    const probe = createProbeKit(machine, rig)
    const cleared = new Set<Group>()
    // The guide asks the operator to clear the work area. Set loose objects
    // aside visually, retaining the same identities, attachments and history.
    function clear(dual: boolean) {
      const tiles: string[] = []
      for (const [slot, item] of Object.entries(menu.state)) {
        if (!item || !/^[ABCD][1-4]/.test(slot)) continue
        if (hardware.includes(item.part)) {
          // Preserve the common carriers, towers, and the waste chute. Its
          // removal is a separate instruction after fitting the probe.
          const inReach = dual && ['D1', 'D2', 'C3', 'D3'].includes(slot)
          if (
            slot !== 'C2' &&
            !(inReach && ['trash', 'reader', 'magnetic', 'temperature', 'shaker'].includes(item.part))
          )
            continue
          tiles.push(slot)
        }
        const g = machine.installed.get(item.id)
        if (g?.visible) {
          g.visible = false
          cleared.add(g)
        }
      }
      machine.serviceClearance(tiles)
    }
    sequence.begin(reduced.matches)
    if (menu.selected || menu.settingsPage || menu.tray) actions.config(null)
    menu.zones = false
    return {
      rig,
      probe,
      cleared,
      clear,
      unlocked: false,
      plate: undefined as Group | undefined,
      chute: undefined as ReturnType<typeof temporaryChute> | undefined,
    }
  }
  function end() {
    if (!session) return
    session.probe.dispose()
    session.chute?.restore()
    session.plate?.removeFromParent()
    for (const group of session.cleared) group.visible = true
    machine.serviceClearance([])
    session.rig.reset()
    try {
      operator.maintenanceHome()
      sequence.finish(menu.open)
    } finally { operator.end() }
    session = undefined
    current = undefined
    overlay = undefined
    menu.installation = undefined
    choose = cancelPending = undefined
    guide.finish()
    shadow()
    update()
  }
  function display() {
    if (overlay?.phase === 'waiting') guide.approach()
  }
  function pause() {
    if (!overlay || !current) return
    overlay.paused = !overlay.paused
    current.last = undefined
    update()
    invalidate()
  }
  function cancel() {
    if (!overlay || overlay.phase === 'saving') return
    guide.cancelWalk()
    if (overlay.phase === 'waiting') {
      if (!guide.reach().readable) guide.approach()
      screen.exitInstrumentWizard()
    } else cancelPending?.()
  }
  function show(p: Playback, ms: number) {
    if (current !== p || !overlay) return
    const { motion } = p
    try {
      if (ms >= motion.duration && sequence.putDown(() => show(p, motion.duration))) return
      if (ms >= motion.duration && overlay.instrument === 'home' &&
          sequence.restoreWindow(menu.open, () => show(p, motion.duration))) return
      p.elapsed = Math.min(ms, motion.duration)
      motion.sample(p.elapsed)
      if (sequence.interactive && p.elapsed < motion.duration)
        sequence.show(motion.hands?.(p.elapsed), p.station, p.elapsed === 0 && p.last === undefined)
      const progress = motion.duration ? p.elapsed / motion.duration : 1
      if (Math.floor(progress * 60) !== Math.floor(overlay.progress * 60)) {
        if (Math.floor(p.elapsed / 120) !== Math.floor((overlay.progress * motion.duration) / 120)) shadow()
        overlay.progress = progress
        update()
      }
      invalidate()
      if (progress >= 1) {
        current = undefined
        p.finish()
      }
    } catch (e) {
      current = undefined
      p.fail(e)
    }
  }
  function tick(time: number) {
    if (!current || overlay?.paused) return
    const dt = current.last === undefined ? 0 : Math.max(0, Math.min(120, time - current.last))
    current.last = time
    if (sequence.held(dt)) return
    const lead = Math.min(current.settleMs, dt)
    current.settleMs -= lead
    if (current.settleMs > 0) invalidate()
    else show(current, current.elapsed + dt - lead)
  }

  async function play(action: InstrumentAction, mount: InstrumentMount): Promise<InstrumentPart | null> {
    if (
      menu.environment !== 'lab' ||
      menu.busy ||
      menu.switching ||
      menu.installation !== overlay ||
      current
    )
      throw new Error('Flex busy')
    if (!session) {
      operator.begin()
      try { session = createSession() }
      catch (error) { operator.end(); throw error }
    }
    const job = session
    const { rig } = job
    let state = menu.state
    const anchor = machine.anchors.get(mount)!
    if (action === 'front' || action === 'front96' || action === 'lower96') job.clear(action !== 'front')
    let cancelled = false
    let result = instrumentAt(state, mount)
    const hud: InstrumentOverlay = {
      instrument: action,
      phase: 'preparing',
      mount,
      choices: [],
      paused: false,
      progress: 0,
      cleared: !!job.cleared.size,
      pick: () => undefined,
      choose: () => {},
      display,
      pause,
      cancel,
      select(part) {
        if (overlay === hud && hud.choices.includes(part)) choose?.(part)
      },
      skip() {
        if (current && overlay === hud) {
          sequence.skip()
          show(current, current.motion.duration)
        }
      },
    }
    overlay = menu.installation = hud
    let settleMs = 0
    const station =
      action === 'removeChute' || action === 'returnChute'
        ? 'deckRight'
        : action.startsWith('calibrate')
          ? 'calibration'
          : 'instrument'
    if (action !== 'check' && !sequence.interactive) {
      // Leave the first frame of a new operation visible for a short beat.
      // The clock, skip and reduced motion never await a camera event.
      settleMs = guide.observe(station)
    }
    let rejectPending: ((e: unknown) => void) | undefined
    cancelPending = () => {
      cancelled = true
      current = undefined
      rejectPending?.(abort())
    }
    function guard() {
      if (cancelled || session !== job || hud !== overlay) throw abort()
      if (state !== menu.state) throw new Error('Configuration changed')
    }
    function phase(value: InstrumentOverlay['phase']) {
      hud.phase = value
      hud.paused = false
      hud.progress = 0
      update()
      shadow()
    }
    // Resource loading can finish after an exit. Only a live action is
    // allowed to insert the detached clone, even if its shaders finish later.
    async function loadPreview(part: InstrumentPart | 'bridge96') {
      try {
        return await new Promise<Group>((resolve, reject) => {
          rejectPending = reject
          machine.instrumentPreview(part).then(resolve, reject)
        })
      } finally {
        rejectPending = undefined
      }
    }
    async function animate(motion: Motion) {
      try {
        guard()
        phase('moving')
        await new Promise<void>((resolve, reject) => {
          rejectPending = reject
          const p: Playback = { motion, elapsed: 0, settleMs, station, finish: resolve, fail: reject }
          settleMs = 0
          current = p
          show(p, reduced.matches ? motion.duration : 0)
        })
        guard()
      } finally {
        rejectPending = undefined
        sequence.clear()
        motion.dispose?.()
      }
    }
    async function service(move: Parameters<typeof operator.plan>[0]) {
      guard()
      const stage = operator.plan(move, rig.linked, rig.read())
      await animate(rig.motion(move, stage.path))
      stage.commit()
    }
    function place(mode: 'front' | 'front96' | 'lower96') {
      if (!atServicePosition(rig.read(), mode))
        throw new Error('Mount has not reached maintenance position')
    }
    async function attach(remove: boolean) {
      const dual = remove ? !!result && heads.includes(result) : action === 'attach96'
      place(dual ? 'lower96' : 'front')
      if (dual && !remove && !job.plate) throw new Error('Mounting plate required')
      if (!remove) {
        const parts = selectableTools(state, mount, dual)
        if (!parts.length) throw new Error('Mount occupied')
        if (parts.length === 1) result = parts[0]
        else {
          hud.choices = parts
          phase('select')
          result = await new Promise<InstrumentPart>((resolve, reject) => {
            choose = resolve
            rejectPending = reject
          })
          choose = rejectPending = undefined
          guard()
        }
      }
      if (!result) throw new Error('Missing instrument')
      const command = instrumentChange(state, mount, result, remove)
      phase('preparing')
      const preview = await loadPreview(result)
      guard()
      const original = remove ? machine.installed.get(state[mount]!.id) : undefined
      const plate = preview.getObjectByName('bridge96') as Group | undefined
      if (dual && !plate) throw new Error('Missing bridge')
      if (plate) plate.removeFromParent()
      if (remove && plate) anchor.add(plate)
      if (original) original.visible = false
      anchor.add(preview)
      let success = false
      try {
        await animate(toolMotion(preview, result, remove))
        phase('saving')
        success = await actions.commitInstallation(command)
        if (!success) throw new Error('Instrument not saved')
        if (dual) {
          if (remove) {
            job.plate = plate
            job.unlocked = true
          } else {
            job.plate?.removeFromParent()
            job.plate = undefined
          }
        }
      } finally {
        if (!success) plate?.removeFromParent()
        if (original) original.visible = true
        preview.removeFromParent()
      }
      // The 96-channel head is no longer mounted. The carriage returns to
      // the two-axis service position before prompting to unpin the plate.
      if (dual && remove) {
        state = menu.state
        await service('plateRelease')
      }
    }
    phase('preparing')
    try {
      switch (action) {
        case 'front':
        case 'front96':
        case 'lower96':
          await service(action)
          break
        case 'home':
          job.probe.dispose()
          job.chute?.restore()
          job.plate?.removeFromParent()
          job.plate = undefined
          job.unlocked = false
          rig.setLinked(heads.includes(state.left?.part ?? ''))
          await service('home')
          break
        case 'unlockCarriage':
        case 'lockCarriage': {
          const lock = action === 'lockCarriage'
          if (!lock) place('front96')
          await animate(carriageMotion(machine.anchors.get('right')!.parent!, rig, lock))
          job.unlocked = !lock
          if (lock) await service('lockCarriage')
          break
        }
        case 'fitPlate': {
          place('front96')
          if (!job.unlocked) throw new Error('Carriage locked')
          const plate = await loadPreview('bridge96')
          guard()
          job.plate = plate
          anchor.add(plate)
          await animate(plateMotion(plate, rig, false))
          rig.setLinked(true)
          await service('plateReady')
          break
        }
        case 'removePlate': {
          if (!job.plate) throw new Error('Plate missing')
          if (!job.unlocked) throw new Error('Carriage locked')
          // Back from an uncommitted attachment still needs the lowering leg.
          if (atServicePosition(rig.read(), 'lower96')) await service('plateRelease')
          rig.setLinked(false)
          await animate(plateMotion(job.plate, rig, true))
          job.plate.removeFromParent()
          job.plate = undefined
          break
        }
        case 'attach':
        case 'attach96':
        case 'detach':
          await attach(action === 'detach')
          break
        case 'check':
          if (!result || !machine.installed.has(state[mount]!.id))
            throw new Error('Instrument not detected')
          await animate({ duration: 1150, sample() {} })
          break
        case 'removeChute':
        case 'returnChute': {
          const base = state.D3 && machine.installed.get(state.D3.id)
          if (!base) throw new Error('Chute missing')
          job.chute ??= temporaryChute(base)
          await animate(job.chute.motion(action === 'returnChute'))
          break
        }
        default:
          if (!result) throw new Error('Missing instrument')
          await animate(job.probe.motion(action, mount, result))
      }
      return result
    } finally {
      choose = cancelPending = undefined
      if (session === job) {
        hud.phase = 'waiting'
        if (sequence.interactive && !cancelled) guide.approach()
        shadow()
        update()
      }
    }
  }
  screen.bindInstruments({ assembly: () => menu.state, play, end, canStart: operator.canStart })
  return {
    tick,
    get pose() {
      return session?.rig.read()
    },
    get elapsed() {
      return current?.elapsed
    },
    get duration() {
      return current?.motion.duration
    },
  }
}
