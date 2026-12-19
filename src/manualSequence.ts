import type { OperatorGuide } from './world/installationCamera'
import type { WorkStation } from './world/workPositions'
import type { PartsTransfer } from './world/partsTransfer'
import { marker, type HandFrame, type ManualAction, type ActionPrompt } from './flex/visual/manualAction.ts'
import type { SceneController } from './flex/runtime/scene'
import { OperatorSession } from './flex/sessions/operator.ts'

// The user can start a job only while the device is idle. An existing job
// owns its intermediate door movements, including restoration on cancellation.
export function operatorControls(manual: ManualAction, scene: SceneController, session = new OperatorSession(scene)) {
  return {
    canStart: () => !scene.blocked,
    begin: () => session.begin(),
    plan: session.plan.bind(session),
    end: () => session.end(),
    maintenanceStart() {
      const { x, y, left, right, extension } = scene.motion
      return { x, y, left, right, extension }
    },
    maintenanceHome() {
      const temporary = !session.active
      if (temporary) session.begin()
      try { session.home() } finally { if (temporary) session.end() }
    },
    setDoor(open: boolean, animate = false) {
      session.door(open, finish => manual.setDoor(open, animate, finish))
    },
  }
}
export type OperatorControls = ReturnType<typeof operatorControls>

// One transient presentation for the existing deck or instrument job.
// Neither a second installation clock nor a second assembly is needed.
// A gate stops only the presentation. The existing session owns commits,
// cancel / skip and (in particular) the non-skippable USB decision.
export function manualSequence(
  manual: ManualAction,
  guide: OperatorGuide,
  update: () => void,
  invalidate: () => void,
  manualActions: () => boolean,
  paused: () => boolean,
  transfer?: PartsTransfer,
  setDoor: OperatorControls['setDoor'] = manual.setDoor,
) {
  let lead = 0
  let ready: (() => void) | undefined
  let afterDoor: (() => void) | undefined
  let interactive = false
  let skipped = false
  const seen = new Set<string>()
  let sequence = 0
  function begin(reduce: boolean) {
    interactive = manualActions() && !reduce
    if (!interactive) setDoor(true)
  }
  function clear() {
    skipped = false
    manual.clear()
    lead = 0
    ready = afterDoor = undefined
    seen.clear()
    sequence++
  }
  function finish(restore?: boolean) {
    clear()
    transfer?.clear()
    manual.releaseTool()
    interactive = false
    if (restore !== undefined) setDoor(restore)
  }
  function skip() {
    clear()
    skipped = true
    transfer?.clear()
    manual.releaseTool()
    if (manual.busy || manual.openness !== 1) setDoor(true)
  }
  function wait(point: ActionPrompt, station: WorkStation, done: () => void, travel?: number, arrive?: () => void) {
    const id = sequence + '-' + point.id
    lead = travel ?? guide.observe(station, point)
    ready = () => {
      arrive?.()
      manual.ask(
        { ...point, id },
        () => {
          done()
          update()
          invalidate()
        },
        paused,
      )
      update()
    }
    invalidate()
  }
  function putDown(resume: () => void) {
    if (!interactive || !manual.borrowed || !manual.park) return false
    manual.present()
    return manual.parkTool(() => {
      guide.finish()
      resume()
    })
  }
  // Restore a window that we opened for this job. A window left open
  // beforehand belongs to the user. Cancel and skip never start a new task.
  function restoreWindow(open: boolean, resume: () => void) {
    if (open || !interactive || skipped || manual.openness === 0) return false
    manual.present()
    lead = guide.observe('instrument', marker('close', manual.doorPoint()))
    ready = () => {
      afterDoor = resume
      setDoor(false, true)
    }
    invalidate()
    return true
  }
  function show(frame: HandFrame | undefined, station: WorkStation, enter = false) {
    if (!interactive) return
    transfer?.mask()
    if (manual.openness !== 1) {
      wait(marker('open', manual.doorPoint(), 0.092), 'instrument', () => {
        afterDoor = () => show(frame, station, true)
        setDoor(true, true)
      })
      return
    }
    const cue = frame?.marker
    if (cue && cue.kind !== 'loosen' && cue.kind !== 'tighten' && putDown(() => show(frame, station))) return
    if (frame?.payload && transfer?.move(frame, station, wait)) {
      if (cue) seen.add(cue.id)
      return
    }
    if (cue && !seen.has(cue.id)) {
      seen.add(cue.id)
      const ask = () => {
        // At a pickup the fingers should not already cover the object.
        // For a drop the same held object must remain in the hand.
        const support = frame.grips.filter((g) => g.role === 'brace')
        const driving = cue.kind === 'loosen' || cue.kind === 'tighten'
        // Keep both supporting contacts through a cable hand-off or pin
        // placement. A prompt must not make the load disappear from one hand.
        if (cue.id.endsWith('-cables') || (cue.kind === 'place' && frame.grips.some(g => g.style === 'pinch')))
          manual.present(frame)
        else if (cue.kind === 'place') manual.present({ grips: frame.grips.filter(g => g.role !== 'brace') })
        else if (support.length && !driving && cue.kind === 'connect') manual.present({ grips: support })
        else manual.present()
        if (frame.tool) frame.tool.visible = false
        wait(cue, station, () => manual.present(frame), undefined, () => {
          if (cue.kind === 'place') manual.present(frame)
          else if (driving && support.length) manual.present({ grips: support })
        })
      }
      if (cue.kind === 'loosen' || cue.kind === 'tighten') {
        manual.clear()
        if (frame.tool) frame.tool.visible = false
        if (
          manual.borrowTool(() => {
            guide.finish()
            ask()
          })
        ) {
          update()
          return
        }
      }
      ask()
      return
    }
    manual.present(frame)
    if (enter) lead = guide.observe(station)
  }
  function held(delta: number) {
    if (manual.busy || manual.prompt || manual.borrowing) return true
    if (transfer?.tick(delta)) return true
    if (afterDoor) {
      const resume = afterDoor
      afterDoor = undefined
      resume()
      return true
    }
    if (lead > 0) {
      lead = Math.max(0, lead - delta)
      invalidate()
      return true
    }
    if (ready) {
      const start = ready
      ready = undefined
      start()
      return true
    }
    return false
  }
  return {
    begin,
    finish,
    show,
    held,
    putDown,
    restoreWindow,
    clear,
    skip,
    get interactive() {
      return interactive
    },
  }
}
export type ManualSequence = ReturnType<typeof manualSequence>
