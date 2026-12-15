import {
  instrumentAt,
  type InstrumentAction,
  type InstrumentControls,
  type InstrumentMount,
  type InstrumentPart,
} from '../runtime/instruments.ts'
import type { Assembly } from '../runtime/assembly.ts'

export type Operation = 'attach' | 'detach' | 'calibrate'
export type Page =
  | 'choose'
  | 'before'
  | 'mount'
  | 'firmware'
  | 'attached'
  | 'detach'
  | 'detached'
  | 'cleared'
  | 'carriage'
  | 'plate'
  | 'takePlate'
  | 'lock'
  | 'probe'
  | 'removeProbe'
  | 'removeChute'
  | 'returnChute'
  | 'frontPin'
  | 'rearPin'
  | 'storePin'
  | 'calibrated'
export type InstrumentSession = {
  mode: Operation
  mount: InstrumentMount
  dual: boolean
  other: InstrumentMount | null
  part: InstrumentPart | null
  chute: boolean
  pin: 'front' | 'rear' | 'stored'
  steps: Page[]
  index: number
  busy: InstrumentAction | null
  error: string | null
  exiting: boolean
}

function session(state: Assembly, mount: InstrumentMount, mode: Operation): InstrumentSession {
  const part = instrumentAt(state, mount)
  const other = mount === 'left' ? 'right' : 'left'
  const dual = part === 'head200' || part === 'head1000'
  const job: InstrumentSession = {
    mode,
    mount,
    part,
    dual,
    other: mode === 'attach' && mount !== 'extension' && state[other] ? other : null,
    // Clearance applies to combined chute fixtures as well as standalone D3.
    chute: Object.values(state).some((item) => item && /chute/i.test(item.part)),
    pin: 'stored',
    steps: [],
    index: 0,
    busy: null,
    error: null,
    exiting: false,
  }
  job.steps = mode === 'attach' && mount !== 'extension' ? ['choose'] : stepsFor(job)
  return job
}

// Flex 10.1.0, getPipetteWizardSteps / getGripperWizardSteps.
// The type selector precedes the numbered wizard. Firmware checks advance automatically.
function stepsFor(job: InstrumentSession): Page[] {
  const { mode, mount, dual, other, chute } = job
  const steps: Page[] = ['before']
  if (mode === 'detach') {
    steps.push('detach')
    if (dual) steps.push('takePlate', 'lock')
    return [...steps, 'detached']
  }
  if (mode === 'attach') {
    if (dual && other) steps.push('detach', 'cleared')
    if (dual) steps.push('carriage', 'plate')
    steps.push('mount', 'firmware', 'attached')
  }
  if (mount === 'extension') steps.push('frontPin', 'rearPin', 'storePin')
  else {
    steps.push('probe')
    if (dual && chute) steps.push('removeChute')
    steps.push('removeProbe')
    if (dual && chute) steps.push('returnChute')
  }
  return [...steps, 'calibrated']
}

function actions(job: InstrumentSession): InstrumentAction[] {
  switch (job.steps[job.index]) {
    case 'before':
      return [!job.dual || job.other ? 'front' : job.mode === 'attach' ? 'front96' : 'lower96']
    case 'cleared':
      return ['front96']
    case 'carriage':
      return ['unlockCarriage']
    case 'plate':
      return ['fitPlate']
    case 'takePlate':
      return ['removePlate']
    case 'lock':
      return ['lockCarriage']
    case 'mount':
      return [job.dual ? 'attach96' : 'attach']
    case 'detach':
      return ['detach']
    case 'firmware':
      return ['check']
    case 'probe':
      return job.dual && job.chute ? ['attachProbe'] : ['attachProbe', 'calibrate']
    case 'removeChute':
      return ['removeChute', 'calibrate']
    case 'removeProbe':
      return ['removeProbe']
    case 'returnChute':
      return ['returnChute']
    case 'frontPin':
      return job.pin === 'front' ? ['calibrateFront'] : ['frontPin', 'calibrateFront']
    case 'rearPin':
      return job.pin === 'rear' ? ['calibrateRear'] : ['rearPin', 'calibrateRear']
    case 'storePin':
      return ['storePin']
    case 'calibrated':
    case 'detached':
      return ['home']
    default:
      return []
  }
}

export function createInstrumentFlow(controls: InstrumentControls, refresh: () => void, close: () => void) {
  let current: InstrumentSession | null = null
  let retry: (() => void) | undefined
  let homeFailed = false
  const setupKeys = ['left', 'right', 'extension', 'D3']
  let beforeMotion: (string | undefined)[] | undefined

  function finish() {
    current = null
    retry = undefined
    homeFailed = false
    beforeMotion = undefined
    controls.end()
    close()
    refresh()
  }

  // Retry only the failed motion. In particular an instrument already recognized
  // by Flex must not be reattached when the subsequent check fails.
  async function run(job: InstrumentSession, pending: InstrumentAction[], next: number) {
    if (current !== job || job.busy) return
    job.exiting = false
    job.error = null
    retry = undefined
    while (pending.length) {
      const action = pending[0]
      const mount =
        job.dual && job.other && (action === 'front' || action === 'detach') ? job.other : job.mount
      job.busy = action
      homeFailed = false
      refresh()
      try {
        const part = await controls.play(action, mount)
        if (current !== job) return
        beforeMotion = undefined
        if (action === 'attach' || action === 'attach96') {
          if (!part) throw new Error('Instrument not detected')
          job.part = part
        }
        if (action === 'frontPin') job.pin = 'front'
        if (action === 'rearPin') job.pin = 'rear'
        if (action === 'storePin') job.pin = 'stored'
        pending.shift()
      } catch (e) {
        if (current !== job) return
        job.busy = null
        if (e instanceof Error && e.name === 'AbortError') return finish()
        homeFailed = action === 'home'
        job.error = e instanceof Error ? e.message : String(e)
        retry = () => void run(job, pending, next)
        refresh()
        return
      }
    }
    job.busy = null
    if (next >= job.steps.length) return finish()
    job.index = next
    if (job.steps[next] === 'firmware') return advance()
    refresh()
  }

  function advance(): void {
    const job = current
    if (!job || job.busy) return
    if (!checkSetup()) return
    if (job.exiting) {
      if (job.index === 0 || homeFailed) return finish()
      void run(job, ['home'], job.steps.length)
      return
    }
    if (retry) return retry()
    if (job.steps[job.index] === 'choose') {
      if (job.dual) {
        job.mount = 'left'
        if (job.other) job.part = instrumentAt(controls.assembly(), job.other)
      }
      job.steps = stepsFor(job)
      refresh()
      return
    }
    void run(job, actions(job), job.index + 1)
  }

  // Until positioning starts the simulator can still load another configuration.
  // Do not detach an instrument that was never presented to the user.
  function checkSetup() {
    if (!beforeMotion || current?.busy) return true
    const latest = controls.assembly()
    if (setupKeys.some((key, index) => latest[key]?.id !== beforeMotion?.[index])) {
      finish()
      return false
    }
    return true
  }

  function requestExit(): boolean {
    const job = current
    if (!job) return false
    if (job.busy) return true
    const page = job.steps[job.index]
    if (job.error === null && page === 'before') finish()
    else {
      job.exiting = !job.exiting
      refresh()
    }
    return true
  }

  function backTarget(): number | null {
    const job = current
    if (!job || job.busy || job.error !== null) return null
    const page = job.steps[job.index]
    if (job.mount === 'extension') {
      if (page === 'rearPin' || page === 'storePin') return job.index - 1
      return page === 'detach' ? 0 : null
    }
    if (page === 'removeProbe') return job.mode === 'calibrate' ? 0 : job.steps.indexOf('probe')
    if (
      page === 'mount' ||
      page === 'detach' ||
      page === 'plate' ||
      (job.mode === 'calibrate' && page === 'probe')
    ) {
      // Do not undo a committed detach when going back during a 96-channel swap.
      return job.dual && job.other && page !== 'detach' ? job.steps.indexOf('cleared') : 0
    }
    return null
  }

  return {
    begin(mount: InstrumentMount, mode: Operation) {
      if (current || controls.canStart?.() === false) return
      const state = controls.assembly()
      beforeMotion = setupKeys.map((key) => state[key]?.id)
      current = session(state, mount, mode)
      refresh()
    },
    get current() {
      return current
    },
    get step() {
      if (!current) return null
      if (current.busy) return 'busy:' + current.busy
      if (current.exiting) return 'exit'
      if (current.error !== null) return 'error'
      return current.steps[current.index]
    },
    choose(dual: boolean) {
      if (current?.steps[current.index] !== 'choose' || current.exiting) return
      current.dual = dual
      refresh()
    },
    get canGoBack() {
      return backTarget() !== null
    },
    back() {
      const target = backTarget()
      if (!current || target === null) return
      const undo: InstrumentAction[] = []
      const page = current.steps[current.index]
      if (page === 'removeProbe') {
        undo.push('removeProbe')
        if (current.dual && current.chute) undo.push('returnChute')
      }
      if (page === 'rearPin' && current.pin === 'rear') undo.push('storePin')
      if (current.dual && page === 'mount') undo.push('removePlate')
      if (current.dual && (page === 'mount' || page === 'plate')) undo.push('lockCarriage')
      if (target === 0 || current.steps[target] === 'cleared') undo.push('home')
      void run(current, undo, target)
    },
    requestExit,
    checkSetup,
    advance,
  }
}
export type InstrumentFlow = ReturnType<typeof createInstrumentFlow>
