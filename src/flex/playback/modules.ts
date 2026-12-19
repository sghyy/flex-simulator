import { t } from '../../i18n.ts'
import type { ReplayLayout } from './layout.ts'
import type { AnalysisCommand } from './types.ts'

export { createModuleView } from './modulesView.ts'

type Key = { at: number }
type Joint = Key & { from: number; to: number; duration: number }
type Orbit = Key & { turns: number; rpm: number; stop?: number }
type Identification = Key & { color: string }
type Shuttle = Key & { duration: number; reverse: boolean; instance: string }
type ModuleKey = Key & {
  joint?: Joint
  orbit?: Orbit
  identify?: Identification
  shuttle?: Shuttle
  targetTemperature?: number | null
  lidTarget?: number | null
  ventOpen?: boolean
  pump?: 'power' | 'pressure' | 'profile' | 'off'
  count?: number
  readerOpen?: boolean
}
type Status = 'idle' | 'off' | 'updating' | 'success' | 'paused' | 'recovery'
type Note = Key & { end: number; zh: string; en: string }
const spinDelay = 350
export const shuttleMs = 4042 // R10 Shuttle_transfer duration, GLB presentation time.
const progress = (ms: number, duration: number) => Math.max(0, Math.min(1, ms / duration))

// 10.1.0 RetrieveResult and StoreResult use different names. The adapter,
// when present, is the root. Its primary and lid already inherit its motion.
export function shuttleCarrier(c: AnalysisCommand): string {
  const r = c.result
  return c.commandType === 'flexStacker/store'
    ? r.adapterLabwareId ?? r.primaryLabwareId : r.adapterId ?? r.labwareId
}

function latest<T extends Key>(keys: readonly T[], ms: number): T | undefined {
  let lo = 0, hi = keys.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (keys[mid].at <= ms) lo = mid + 1
    else hi = mid
  }
  return keys[lo - 1]
}

// Phase belongs to the recording. Rendering twice, seeking backwards or changing
// playback speed must never change the position at one particular timestamp.
function orbitAt(key: Orbit | undefined, ms: number) {
  if (!key || !key.rpm) return { rpm: 0, turns: 0, settle: 0 }
  const elapsed = ms - key.at
  const settle = key.stop ? progress(elapsed, key.stop) : 0
  if (settle >= 1) return { rpm: 0, turns: 0, settle: 0 }
  return { rpm: key.rpm, turns: key.turns + elapsed * key.rpm / 60000, settle }
}

function pose(key: ModuleKey, ms: number) {
  const { joint, shuttle, orbit, ...state } = key
  const u = shuttle && progress(ms - shuttle.at, shuttle.duration)
  return {
    ...state,
    opening: joint ? joint.from + (joint.to - joint.from) * progress(ms - joint.at, joint.duration) : 0,
    latchKnown: !!joint,
    shuttle: u === undefined ? 0 : shuttle?.reverse ? 1 - u : u,
    carrier: u !== undefined && u < 1 ? shuttle?.instance : undefined,
    ...orbitAt(orbit, ms),
  }
}
export type ModulePose = ReturnType<typeof pose>

const barFrames = new Map<string, Status[]>([
  ['confirm', ['success', 'off', 'success']],
  ['disco', ['paused', 'success', 'recovery', 'paused']],
])

/** Sparse visual keys, indexed by the recorded module ID, including two identical modules. */
export function createModuleTrack(layout: ReplayLayout, initialRails = true) {
  const keys = new Map<string, ModuleKey[]>()
  for (const [id, slot] of layout.modules) {
    const part = layout.assembly[slot]?.part
    // 10.1.0 simulation initializes both lids closed. The shaker latch is
    // unknown until reported; leave its authored resting pose in the meantime.
    keys.set(id, [{ at: 0, ...(part === 'reader' && { readerOpen: false }) }])
  }
  const lights: (Key & { on: boolean })[] = []
  const strip: (Key & { status: Status })[] = []
  const notes: Note[] = []

  function decode(c: AnalysisCommand, at: number): number | undefined {
    const { commandType: type, params: p, result } = c
    if (type === 'setRailLights') {
      lights.push({ at, on: p.on })
      return 180
    }
    if (type === 'setStatusBar') {
      const frames = barFrames.get(p.animation)
      if (!frames && !['idle', 'off', 'updating'].includes(p.animation)) return undefined
      // Only the latest request owns the strip. A new request interrupts a pulse.
      while (strip.length && strip[strip.length - 1].at >= at) strip.pop()
      if (frames) {
        frames.forEach((status, i) => strip.push({ at: at + 230 * i, status }))
        strip.push({ at: at + 230 * frames.length, status: 'idle' })
        return 230 * frames.length
      }
      strip.push({ at, status: p.animation })
      return 180
    }
    if (type !== 'identifyModule' && !/^(thermocycler|heaterShaker|absorbanceReader|temperatureModule|vacuumModule|flexStacker)\//.test(type)) return undefined
    const id: string = p.moduleId
    const seq = keys.get(id)
    const slot = layout.modules.get(id)
    if (!seq || !slot) throw Error(t('未找到记录中的模块', 'Unknown module in recording'))
    const prev = seq[seq.length - 1]
    const show = (duration: number, changes: Partial<ModuleKey>, zh: string, en: string) => {
      seq.push({ ...prev, ...changes, at })
      const address = layout.assembly[slot]?.part.startsWith('stacker') ? slot[0] + '4' : slot
      notes.push({ at, end: at + duration, zh: address + ' · ' + zh, en: address + ' · ' + en })
      return duration
    }
    switch (type) {
      case 'thermocycler/openLid':
      case 'thermocycler/closeLid':
      case 'heaterShaker/openLabwareLatch':
      case 'heaterShaker/closeLabwareLatch': {
        const latch = type.endsWith('Latch')
        const from = pose(prev, at).opening
        const to = Number(type.includes('/open'))
        // Same presentation timings as the corresponding installed Flex joints.
        const duration = from === to ? 120 : latch ? 940 : 2050
        return show(duration, { joint: { at, duration, from, to } },
          (latch ? '锁扣' : '盖体') + (to ? '打开' : '闭合'), (to ? 'Open ' : 'Close ') + (latch ? 'latch' : 'lid'))
      }
      case 'absorbanceReader/openLid':
      case 'absorbanceReader/closeLid':
        // The gripper track owns the lid mesh. This key is at the transfer end.
        seq.push({ ...prev, at, readerOpen: type.endsWith('/openLid') })
        return undefined
      case 'heaterShaker/setShakeSpeed':
      case 'heaterShaker/setAndWaitForShakeSpeed':
      case 'heaterShaker/deactivateShaker': {
        const rpm = type.endsWith('/deactivateShaker') ? 0 : p.rpm
        if (!Number.isFinite(rpm) || rpm < 0) throw Error(t('缺少振荡速度', 'Missing shaker speed'))
        const prior = orbitAt(prev.orbit, at)
        const orbit: Orbit = rpm ? { at, rpm, turns: prior.turns }
          : { at, rpm: prior.rpm, turns: prior.turns, stop: spinDelay }
        return show(spinDelay, { orbit }, rpm ? '振荡 ' + rpm + ' rpm' : '停止振荡', rpm ? 'Shake ' + rpm + ' rpm' : 'Stop shaking')
      }
      case 'temperatureModule/setTargetTemperature':
      case 'heaterShaker/setTargetTemperature':
      case 'thermocycler/setTargetBlockTemperature':
      case 'thermocycler/setTargetLidTemperature': {
        const lid = type.endsWith('/setTargetLidTemperature')
        const target = result.targetBlockTemperature ?? result.targetLidTemperature ?? result.targetTemperature ?? p.celsius
        if (!Number.isFinite(target)) throw Error(t('缺少目标温度', 'Missing temperature target'))
        const value = target + ' °C'
        return show(250, lid ? { lidTarget: target } : { targetTemperature: target }, '目标 ' + value, 'Target ' + value)
      }
      case 'temperatureModule/deactivate':
      case 'heaterShaker/deactivateHeater':
      case 'thermocycler/deactivateBlock':
      case 'thermocycler/deactivateLid':
        return show(250, type.endsWith('/deactivateLid') ? { lidTarget: null } : { targetTemperature: null }, '停止温控', 'Temperature control off')
      case 'temperatureModule/waitForTemperature':
      case 'heaterShaker/waitForTemperature':
      case 'thermocycler/waitForBlockTemperature':
      case 'thermocycler/waitForLidTemperature':
        return show(1500, {}, '温度等待 · 示意时长', 'Temperature wait · display time')
      case 'thermocycler/runProfile':
      case 'thermocycler/runExtendedProfile':
      case 'thermocycler/startRunExtendedProfile':
        return show(type.includes('/start') ? 250 : 1500, {}, '温控程序 · 仅标记', 'Temperature profile · marker only')
      case 'absorbanceReader/initialize':
      case 'absorbanceReader/read':
        return show(600, {}, '读板仪状态 · 仅标记', 'Reader status · marker only')
      case 'vacuumModule/openVent':
      case 'vacuumModule/closeVent':
        return show(300, { ventOpen: type.endsWith('/openVent') }, '通气阀状态', 'Vent status')
      case 'vacuumModule/startRunProfile':
      case 'vacuumModule/startSetVacuumPower':
      case 'vacuumModule/startSetVacuumPressure':
      case 'vacuumModule/stopVacuum':
        return show(300, { pump: type.endsWith('Power') ? 'power' : type.endsWith('Pressure') ? 'pressure' :
          type.endsWith('Profile') ? 'profile' : 'off' }, '真空模块 · 仅状态', 'Vacuum module · status only')
      case 'identifyModule':
        return show(350, { identify: p.start ? { at, color: (p.color || 'blue').toLowerCase() } : undefined },
          p.start ? '识别模块' : '停止识别', p.start ? 'Identify module' : 'Stop identification')
      case 'flexStacker/setStoredLabware':
      case 'flexStacker/fill':
      case 'flexStacker/empty':
        return show(300, { count: result.count ?? p.count }, '堆栈库存 · 仅状态', 'Stacker inventory · status only')
      case 'flexStacker/store':
      case 'flexStacker/retrieve': {
        const store = type.endsWith('/store')
        const ware = layout.wares.get(shuttleCarrier(c))
        if (!ware) throw Error(t('缺少堆栈载具记录', 'Missing stacker carrier record'))
        const count = prev.count === undefined ? undefined : prev.count + (store ? 1 : -1)
        if (store && p.strategy === 'manual')
          return show(300, { count }, '手动放入 · 仅更新位置', 'Manual placement · position only')
        return show(shuttleMs, { count, shuttle: { at, duration: shuttleMs, reverse: store, instance: ware.instance } },
          store ? '收回载具' : '送出载具', store ? 'Store carrier' : 'Retrieve carrier')
      }
    }
    return undefined
  }

  function sample(ms: number) {
    const modules = new Map<string, ModulePose>()
    for (const [id, seq] of keys) modules.set(id, pose(latest(seq, ms) ?? seq[0], ms))
    return {
      railLights: latest(lights, ms)?.on ?? initialRails,
      statusBar: latest(strip, ms)?.status ?? 'idle',
      modules,
    }
  }

  function summary(ms: number, english = false) {
    const note = latest(notes, ms)
    if (note && ms <= note.end) return english ? note.en : note.zh
    const labels: string[] = []
    for (const [id, seq] of keys) {
      const key = latest(seq, ms)
      if (!key) continue
      const rpm = orbitAt(key.orbit, ms).rpm
      if (rpm) labels.push(layout.modules.get(id) + ' · ' + rpm + ' rpm')
    }
    return labels.join('   ')
  }
  return { decode, sample, summary }
}

export type ModuleTrack = ReturnType<typeof createModuleTrack>
