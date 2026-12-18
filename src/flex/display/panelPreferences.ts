// Local to the virtual touch screen. Never write to the assembly, run file,
// browser camera, OS network or the outer graphics/preferences store.
export const minutes = [0, 3, 5, 10, 15, 30, 60]
export const channels = ['Stable', 'Beta', 'Alpha']
export const zoomLevels = [1, 1.5, 2]
export const cameraDefaults = { zoom: 1, brightness: 50, contrast: 50, saturation: 50 }
const defaults = {
  name: 'Opentrons Flex', sleep: 0, display: 6, channel: 'Stable',
  leds: true, updates: true, includeSource: false, recovery: true, homeOnBoot: true,
  disableStackerSensors: false, developer: false, analytics: false,
  camera: false, live: false, recoveryImage: false, ...cameraDefaults,
  forceHttpPolling: false, protocolStats: false, enableRunNotes: false, protocolTimeline: false,
  enableLabwareCreator: false, reactQueryDevtools: false, reactScan: false,
  quickTransferProtocolContentsLog: false, robotSearchBar: false, showGitDetails: false,
}
export type PanelValues = typeof defaults
export type Switch = {[K in keyof PanelValues]: PanelValues[K] extends boolean ? K : never}[keyof PanelValues]
const key = 'flex-simulator.odd.v1'
export function parsePreferences(raw: unknown): PanelValues {
  const value = { ...defaults }
  if (raw && typeof raw === 'object') {
    const saved = raw as Record<string, unknown>
    for (const id of Object.keys(defaults) as (keyof PanelValues)[]) {
      const next = saved[id]
      if (typeof next === 'boolean' && typeof defaults[id] === 'boolean') value[id as Switch] = next
      if (typeof next === 'number' && Number.isFinite(next)) {
        if (id === 'display' && Number.isInteger(next) && next >= 1 && next <= 6) value.display = next
        if (id === 'sleep' && minutes.includes(next)) value.sleep = next
        if (id === 'zoom' && zoomLevels.includes(next)) value.zoom = next
        if (['brightness','saturation','contrast'].includes(id) && next >= 0 && next <= 100 && next % 25 === 0)
          Object.assign(value, { [id]: next })
      }
    }
    if (typeof saved.name === 'string' && saved.name.trim() && saved.name.length <= 128) value.name = saved.name.trim()
    if (typeof saved.channel === 'string' && channels.includes(saved.channel)) value.channel = saved.channel
  }
  if (!value.developer && value.channel === 'Alpha') value.channel = 'Stable'
  return value
}
export function createPanelPreferences(initial?: Partial<PanelValues>) {
  let state = parsePreferences(initial)
  if (!initial) try { state = parsePreferences(JSON.parse(localStorage.getItem(key) ?? 'null')) }
  catch { /* Sandboxed file URLs may have no storage. */ }
  return {
    get data() { return state },
    change(changes: Partial<PanelValues>) {
      state = parsePreferences({ ...state, ...changes })
      if (initial) return
      try { localStorage.setItem(key, JSON.stringify(state)) }
      catch { /* Keep edits active for this page session. */ }
    },
    toggle(id: Switch) { this.change({ [id]: !state[id] }) },
  }
}
export type PanelPrefs = ReturnType<typeof createPanelPreferences>
