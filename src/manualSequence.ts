import type { OperatorGuide } from './world/installationCamera'
import type { WorkStation } from './world/workPositions'
import { marker, type HandFrame, type ManualAction, type ActionPrompt } from './flex/visual/manualAction.ts'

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
) {
  let lead = 0
  let ready: (() => void) | undefined
  let afterDoor: (() => void) | undefined
  let interactive = false
  const seen = new Set<string>()
  let sequence = 0
  let requested = false
  function begin(reduce: boolean) {
    interactive = manualActions() && !reduce
    requested = false
    if (!interactive) manual.setDoor(true)
  }
  function clear() {
    manual.clear()
    lead = 0
    ready = afterDoor = undefined
    seen.clear()
    sequence++
  }
  function finish() {
    clear()
    manual.releaseTool()
    interactive = false
  }
  function skip() {
    clear()
    manual.abortBorrow()
    if (manual.openness !== 1) manual.setDoor(true)
  }
  function wait(point: ActionPrompt, station: WorkStation, done: () => void) {
    const id = sequence + '-' + point.id
    lead = guide.observe(station, point)
    ready = () => {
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
  function show(frame: HandFrame | undefined, station: WorkStation, enter = false) {
    if (!interactive) return
    if (manual.openness !== 1) {
      wait(marker('open', manual.doorPoint(), 0.092), 'instrument', () => {
        afterDoor = () => show(frame, station, true)
        manual.setDoor(true, true)
      })
      return
    }
    const cue = frame?.marker
    if (cue && !seen.has(cue.id)) {
      seen.add(cue.id)
      const ask = () => {
        // At a pickup the fingers should not already cover the object.
        // For a drop the same held object must remain in the hand.
        manual.present(cue.kind === 'place' ? frame : undefined)
        if (frame.tool) frame.tool.visible = false
        wait(cue, station, () => manual.present(frame))
      }
      if (!requested && (cue.kind === 'loosen' || cue.kind === 'tighten')) {
        requested = true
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
    clear,
    skip,
    get interactive() {
      return interactive
    },
  }
}
export type ManualSequence = ReturnType<typeof manualSequence>
