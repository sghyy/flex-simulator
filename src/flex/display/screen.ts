import { loadDisplayFonts } from './displayFonts.ts'
import type { DisplayLanguage } from './messages.ts'
import { createOnboardApp, isMount, NAME } from './onboardApp.ts'
import { createOnboardReplay } from './onboardReplay.ts'
import type { OnboardPlayback } from './onboardPort.ts'
import { createOnboardRenderer } from './onboardRenderer.ts'

/** The same application and framebuffer serve standalone use, the lab and the showroom. */
export function createScreen(onChange?: () => void) {
  const listeners = new Set<() => void>()
  let disposed = false
  const app = createOnboardApp(refresh)
  const { state } = app
  let selectLanguage = app.setLanguage
  const renderer = createOnboardRenderer(app, refresh, lang => selectLanguage(lang))
  const { canvas, editor, settings, tipRemoval, hitAt } = renderer
  let lastDeckTap = { x: 0, y: 0, time: -Infinity }
  let deckRevision = 0

  function refresh() {
    if (disposed) return
    renderer.paint()
    listeners.forEach(listener => listener())
  }

  function refreshProtocol() {
    const { view } = state
    if (app.onboard || view === 'Protocols' || view === NAME || (view === 'Settings' && settings.filesOpen))
      refresh()
  }

  // A gesture can span several refreshes while a hand reaches toward the screen.
  // Ignore timer ticks. Reject a new panel, changed hardware, step, or input authority.
  function pressKey() {
    const { view, overlay, language, wizard, instrumentMenu, moduleIndex, power, command, feedback } = state
    const { onboard } = app
    return JSON.stringify([app.showroom, view, overlay, language, wizard?.step, instrumentMenu, moduleIndex,
      view === 'Settings' ? settings.key() : null, tipRemoval.current, power, command, feedback,
      app.revision, view === 'Deck' ? deckRevision : null,
      onboard && (onboard.active || view === 'Protocols' || view === NAME) ? onboard.key() : null])
  }

  renderer.paint()
  if (onChange) listeners.add(onChange)
  void loadDisplayFonts().then(refresh)
  return {
    canvas,
    preferences:app.preferences,
    refreshPreferences:refresh,
    onPaint(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    dispose() {
      disposed = true
      listeners.clear()
      app.dispose()
      renderer.dispose()
    },
    bindPlayback(port?: OnboardPlayback) {
      if (disposed) return
      app.bindPlayback(port ? createOnboardReplay(renderer.ctx, port, refresh,
        target => renderer.show(target === 'home' ? NAME : 'Protocols')) : undefined)
    },
    // Navigation only. Keep actual edits, confirmations and Start on the device.
    guideTo(target: 'Instruments' | 'Deck' | 'Protocols', id: string) {
      if (disposed || app.showroom || state.installing || state.wizard?.current || state.device?.busy() ||
          state.command || state.feedback || state.overlay || app.onboard?.active || tipRemoval.current ||
          (state.view === 'Deck' && editor.confirming()) || (state.power && state.power !== 'sleep')) return false
      if (state.power === 'sleep') app.wake()
      if (target === 'Protocols') {
        if (!app.onboard?.openSetup(id)) return false
      } else {
        if (target === 'Deck') state.fromDeck = 'Instruments'
        renderer.show(target)
      }
      editor.close()
      deckRevision++
      app.resetSleep()
      refresh()
      return true
    },
    bindDisplay: app.bindDisplay,
    bindDeck: app.bindDeck,
    bindInstruments: app.bindInstruments,
    setModuleControls: app.setModuleControls,
    setShowroom: app.setShowroom,
    setLanguage: app.setLanguage,
    setInstruments: app.setInstruments,
    syncAssembly: app.syncAssembly,
    get language() { return state.language },
    onLanguageChange(fn: (next: DisplayLanguage) => void) {
      selectLanguage = fn
    },
    refreshProtocol,
    refreshRunSetup: refreshProtocol,
    get pressKey() { return pressKey() },
    canHold(x: number, y: number) {
      return !!hitAt(x, y)?.hold
    },
    refreshModules() {
      if (state.view === 'Instruments' || state.view === 'Modules' || state.overlay === 'More') refresh()
    },
    refreshInstruments() {
      if (state.wizard && !state.wizard.checkSetup()) return
      if (state.wizard?.current || state.view === 'Instruments' || isMount(state.view)) refresh()
    },
    exitInstrumentWizard() {
      return state.wizard?.requestExit() ?? false
    },
    get instrumentStep() { return state.wizard?.step ?? null },
    refreshDeck() {
      if (state.view === 'Deck' || (state.view === 'Settings' && settings.key() === 'Devices')) refresh()
    },
    dismissDeckDialog() {
      if (state.view !== 'Deck' || state.feedback || app.onboard?.active || !editor.close()) return false
      deckRevision++
      refresh()
      return true
    },
    setInstalling(active: boolean) {
      state.installing = active
      deckRevision++
      editor.close()
      if (state.view === 'Deck') refresh()
    },
    tap(x: number, y: number, held = false, expectedKey?: string) {
      if (disposed || (expectedKey !== undefined && expectedKey !== pressKey())) return
      if (!(x >= 0 && x < canvas.width && y >= 0 && y < canvas.height)) return
      if (state.power) return app.wake()
      app.resetSleep()
      const hit = hitAt(x, y)
      if (!hit) return
      if (held) {
        if (hit.hold) {
          hit.hold()
          refresh()
        }
        return
      }
      if (state.view === 'Deck' && !app.onboard?.active && !state.feedback) {
        const time = performance.now()
        // A repeated tap on a low slot can land directly on a new confirmation.
        if (editor.confirming() && time - lastDeckTap.time < 350 &&
            Math.hypot(x - lastDeckTap.x, y - lastDeckTap.y) < 16) return
        lastDeckTap = { x, y, time }
        deckRevision++
      }
      hit.run()
      app.resetSleep()
      refresh()
    },
    swipe(dx: number) {
      if (!disposed && !state.power && app.onboard?.active) app.onboard.swipe(dx)
    },
    scroll(deltaY: number) {
      if (disposed || state.power || !Number.isFinite(deltaY)) return
      app.resetSleep()
      const { view, feedback, overlay } = state
      const { onboard } = app
      if (onboard?.active || (onboard && (view === 'Protocols' || view === NAME) && !feedback && !overlay)) {
        if (onboard.scroll(deltaY)) refresh()
        return
      }
      if (feedback || overlay) return
      if (view === 'Deck') {
        if (editor.scroll(deltaY)) refresh()
        return
      }
      if (view === 'Settings' && settings.scroll(deltaY)) refresh()
      else if (tipRemoval.current && tipRemoval.scroll(deltaY)) refresh()
    },
  }
}

export type Screen = ReturnType<typeof createScreen>
