import { heads, type Assembly, type Part } from '../runtime/assembly.ts'
import type { InstrumentControls, InstrumentMount } from '../runtime/instruments.ts'
import type { DeckControls } from './deck.ts'
import { createInstrumentFlow, type InstrumentFlow, type Operation } from './instrumentFlow.ts'
import { messages, type DisplayLanguage } from './messages.ts'
import type { ModuleControls } from './moduleControls.ts'
import type { createOnboardReplay } from './onboardReplay.ts'
import { createPanelPreferences } from './panelPreferences.ts'

export const NAME = 'Opentrons Flex'
export const tabs = [NAME, 'Protocols', 'Instruments', 'Settings'] as const
export type Tab = (typeof tabs)[number]
export type Mount = 'Left' | 'Right' | 'Extension'
export const mountIds: Record<Mount, InstrumentMount> = { Left: 'left', Right: 'right', Extension: 'extension' }
export type View = Tab | 'Deck' | 'Modules' | Mount
export function isMount(view: View): view is Mount {
  return view === 'Left' || view === 'Right' || view === 'Extension'
}
export type Overlay = 'More' | 'restart' | 'shutdown'
export type DisplayControls = {
  lights: () => boolean
  doorClosed: () => boolean
  busy: () => boolean
  toggle: () => Promise<void>
  home: () => Promise<void>
  leds: (on: boolean) => void
  capture: () => Promise<ImageBitmap>
}

function instrumentName(p?: Part) {
  if (!p) return null
  const channels = heads.includes(p) ? 96 : p.startsWith('single') ? 1 : 8
  return 'Flex ' + channels + '-Channel ' + p.match(/\d+$/)?.[0] + ' µL'
}

type Command = 'home' | 'toggle'
type State = {
  view: View
  overlay: Overlay | null
  fromDeck: Tab
  power?: 'sleep' | 'off' | 'restarting'
  command?: Command
  feedback?: 'door' | 'busy' | 'error' | 'lab'
  language: DisplayLanguage
  instruments: Record<Mount, string | null>
  previousInstrument: string | null
  instrumentMenu: boolean
  moduleIndex: number
  installing: boolean
  wizard?: InstrumentFlow
  instrumentControls?: InstrumentControls
  device?: DisplayControls
  controls?: DeckControls
  modules?: ModuleControls
}

/** One device application. Its routes, power state and permissions do not depend on a mesh or camera. */
export function createOnboardApp(refresh: () => void) {
  const preferences = createPanelPreferences()
  const state: State = {
    view: NAME, overlay: null, fromDeck: NAME, language: 'en-US',
    instruments: { Left: null, Right: null, Extension: null }, previousInstrument: null,
    instrumentMenu: false, moduleIndex: 0, installing: false,
  }
  let showroom = false
  let revision = 0
  let assembly: Assembly | undefined
  let timer: number | undefined
  let disposed = false
  let onboard: ReturnType<typeof createOnboardReplay> | undefined

  function show(target: View) {
    state.instrumentMenu = false
    state.feedback = undefined
    state.view = target
    state.overlay = null
  }

  function resetSleep() {
    clearTimeout(timer)
    if (disposed || state.power || !preferences.data.sleep) return
    timer = setTimeout(() => {
      if (state.wizard?.current || state.installing || state.device?.busy() || state.command || onboard?.active)
        return resetSleep()
      state.power = 'sleep'
      refresh()
    }, preferences.data.sleep * 60_000)
  }

  function restart() {
    clearTimeout(timer)
    state.power = 'restarting'
    state.device?.leds(false)
    timer = setTimeout(() => {
      state.power = undefined
      state.device?.leds(preferences.data.leds)
      resetSleep()
      refresh()
    }, 1100)
  }

  function wake() {
    if (state.power === 'off') restart()
    else if (state.power === 'sleep') {
      state.power = undefined
      resetSleep()
    }
    refresh()
  }

  // Check at dispatch, never when painting. A page and its hits can survive a room change.
  function allowHardware() {
    if (showroom) state.feedback = 'lab'
    else if (onboard?.active || state.installing || state.command || state.device?.busy()) state.feedback = 'busy'
    else return true
    return false
  }

  async function submit(action: Command) {
    const { device } = state
    if (action === 'home' && !allowHardware()) return
    if (!device || state.command || device.busy() || onboard?.active) { state.feedback = 'busy'; return }
    if (action === 'home' && !device.doorClosed()) { state.feedback = 'door'; return }
    state.command = action
    try {
      await device[action]()
      state.overlay = null
    } catch {
      state.feedback = 'error'
    } finally {
      state.command = undefined
      refresh()
    }
  }

  function setInstruments(left: string | null, right: string | null, extension: string | null = null) {
    const { instruments, view } = state
    if (left === instruments.Left && right === instruments.Right && extension === instruments.Extension) return
    state.instruments = { Left: left, Right: right, Extension: extension }
    if (isMount(view) && !state.instruments[view] && !state.wizard?.current) show('Instruments')
    if (view === 'Instruments' || isMount(view)) refresh()
  }

  resetSleep()
  return {
    state,
    preferences,
    resetSleep,
    wake,
    show,
    submit,
    get showroom() { return showroom },
    get revision() { return revision },
    get onboard() { return onboard },
    bindPlayback(next?: typeof onboard) {
      onboard?.dispose()
      onboard = next
      revision++
      refresh()
    },
    setShowroom(active: boolean) {
      if (showroom === active) return
      showroom = active
      revision++
    },
    setLanguage(next: DisplayLanguage) {
      if (state.language === next || !Object.hasOwn(messages, next)) return
      state.language = next
      refresh()
    },
    bindDisplay(device: DisplayControls) {
      state.device = device
      device.leds(!state.power || state.power === 'sleep' ? preferences.data.leds : false)
    },
    powerDown(reboot: boolean) {
      if (reboot) restart()
      else {
        state.power = 'off'
        state.device?.leds(false)
      }
    },
    setInstruments,
    syncAssembly(next: Assembly) {
      if (assembly === next) return
      assembly = next
      revision++
      setInstruments(instrumentName(next.left?.part), instrumentName(next.right?.part),
        next.extension ? 'Flex Gripper' : null)
    },
    bindDeck(actions: DeckControls) {
      state.controls = {
        assembly: actions.assembly,
        start(edit) { if (allowHardware()) actions.start(edit) },
      }
      if (state.overlay === 'More' || state.view === 'Deck') refresh()
    },
    bindInstruments(actions: InstrumentControls) {
      state.instrumentControls = actions
      state.wizard = createInstrumentFlow(actions, refresh, () => show('Instruments'))
      if (state.view === 'Instruments' || isMount(state.view)) refresh()
    },
    begin(slot: Mount, operation: Operation) {
      if (!allowHardware()) return
      if (operation === 'attach') state.previousInstrument =
        slot === 'Left' ? state.instruments.Right : state.instruments.Left
      state.wizard?.begin(mountIds[slot], operation)
    },
    setModuleControls(actions: ModuleControls) {
      state.modules = {
        rows: actions.rows,
        toggle(id) { if (allowHardware()) actions.toggle(id) },
      }
      if (state.view === 'Instruments' || state.view === 'Modules') refresh()
    },
    dispose() {
      disposed = true
      clearTimeout(timer)
      onboard?.dispose()
      onboard = undefined
    },
  }
}

export type OnboardApp = ReturnType<typeof createOnboardApp>
