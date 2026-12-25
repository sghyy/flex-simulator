import { recordedStock, recordedUnit } from './stored.ts'
import { t } from '../../i18n.ts'
import { interventionKind } from './semantics.ts'
import type { ReplayLayout } from './layout.ts'
import type { AnalysisCommand } from './types.ts'


import { jointMotion, lighting, timing } from '../motion/controls.ts'
import { latest, pose, orbitAt, spinDelay, barFrames, shuttleMs, type Key, type ModuleKey, type Status, type Note, type Orbit, type ModulePose } from '../motion/modules.ts'
export { shuttleMs, type ModulePose } from '../motion/modules.ts'

export function shuttleCarrier(c: AnalysisCommand): string {
  const r = c.result
  return c.commandType === 'flexStacker/store'
    ? r.adapterLabwareId ?? r.primaryLabwareId : r.adapterId ?? r.labwareId
}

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
  const notes: (Note & {visualOnly:boolean})[] = []

  function decode(c: AnalysisCommand, at: number, waitMs?:number): number | undefined {
    const { commandType: type, params: p, result } = c
    if (type === 'setRailLights') {
      const action=lighting(p.on)
      lights.push({ at, on: action.endState })
      return action.duration
    }
    if (type === 'setStatusBar') {
      const frames = barFrames.get(p.animation)
      if (!frames && !['idle', 'off', 'updating'].includes(p.animation)) return undefined
      // Only the latest request owns the strip. A new request interrupts a pulse.
      while (strip.length && strip[strip.length - 1].at >= at) strip.pop()
      if (frames) {
        frames.forEach((status, i) => strip.push({ at: at + timing.pulse * i, status }))
        strip.push({ at: at + timing.pulse * frames.length, status: 'idle' })
        return timing.pulse * frames.length
      }
      strip.push({ at, status: p.animation })
      return timing.light
    }
    if (type !== 'identifyModule' && type!=='unsafe/flexStacker/manualRetrieve' &&
      !/^(thermocycler|heaterShaker|absorbanceReader|temperatureModule|vacuumModule|flexStacker)\//.test(type)) return undefined
    const id: string = p.moduleId
    const seq = keys.get(id)
    const slot = layout.modules.get(id)
    if (!seq || !slot) throw Error(t('未找到记录中的模块', 'Unknown module in recording'))
    const prev = seq[seq.length - 1]
    const show = (duration: number, changes: Partial<ModuleKey>, zh: string, en: string, visualOnly=false) => {
      seq.push({ ...prev, ...changes, at })
      const address = layout.assembly[slot]?.part.startsWith('stacker') ? slot[0] + '4' : slot
      notes.push({ at, visualOnly, end: at + duration, zh: address + ' · ' + zh, en: address + ' · ' + en })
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
        const motion=jointMotion(latch,from,to)
        return show(motion.duration, { joint: { at, motion } },
          (latch ? '锁扣' : '盖体') + (to ? '打开' : '闭合'), (to ? 'Open ' : 'Close ') + (latch ? 'latch' : 'lid'),from===to)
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
        return show(spinDelay, { orbit }, rpm ? '振荡 ' + rpm + ' rpm' : '停止振荡', rpm ? 'Shake ' + rpm + ' rpm' : 'Stop shaking',true)
      }
      case 'temperatureModule/setTargetTemperature':
      case 'heaterShaker/setTargetTemperature':
      case 'thermocycler/setTargetBlockTemperature':
      case 'thermocycler/setTargetLidTemperature': {
        const lid = type.endsWith('/setTargetLidTemperature')
        const target = result.targetBlockTemperature ?? result.targetLidTemperature ?? result.targetTemperature ?? p.celsius
        if (!Number.isFinite(target)) throw Error(t('缺少目标温度', 'Missing temperature target'))
        const value = target + ' °C'
        const lcd = type.startsWith('temperatureModule/')
        return show(timing.status, lid ? { lidTarget: target } : { targetTemperature: target },
          '目标 ' + value + (lcd ? ' · 模拟读数' : ''), 'Target ' + value + (lcd ? ' · Simulated display' : ''))
      }
      case 'temperatureModule/deactivate':
      case 'heaterShaker/deactivateHeater':
      case 'thermocycler/deactivateBlock':
      case 'thermocycler/deactivateLid':
        return show(timing.status, type.endsWith('/deactivateLid') ? { lidTarget: null } : { targetTemperature: null }, '停止温控', 'Temperature control off')
      case 'temperatureModule/waitForTemperature':
      case 'heaterShaker/waitForTemperature':
      case 'thermocycler/waitForBlockTemperature':
      case 'thermocycler/waitForLidTemperature':
        return show(waitMs??timing.thermalWait, {}, '温度等待 · 示意时长', 'Temperature wait · display time')
      case 'thermocycler/runProfile':
      case 'thermocycler/runExtendedProfile':
      case 'thermocycler/startRunExtendedProfile':
        return show(type.includes('/start') ? timing.status : waitMs??timing.thermalWait, {}, '温控程序 · 仅标记', 'Temperature profile · marker only')
      case 'absorbanceReader/initialize':
      case 'absorbanceReader/read':
        return show(timing.reader, {}, '读板仪状态 · 仅标记', 'Reader status · marker only')
      case 'vacuumModule/openVent':
      case 'vacuumModule/closeVent':
        return show(timing.inventory, { ventOpen: type.endsWith('/openVent') }, '通气阀状态', 'Vent status')
      case 'vacuumModule/startRunProfile':
      case 'vacuumModule/startSetVacuumPower':
      case 'vacuumModule/startSetVacuumPressure':
      case 'vacuumModule/stopVacuum':
        return show(timing.inventory, { pump: type.endsWith('Power') ? 'power' : type.endsWith('Pressure') ? 'pressure' :
          type.endsWith('Profile') ? 'profile' : 'off' }, '真空模块 · 仅状态', 'Vacuum module · status only')
      case 'identifyModule':
        return show(timing.identify, { identify: p.start ? { at, color: (p.color || 'blue').toLowerCase() } : undefined },
          p.start ? '识别模块' : '停止识别', p.start ? 'Identify module' : 'Stop identification')
      case 'flexStacker/setStoredLabware':
      case 'flexStacker/fill':
      case 'flexStacker/empty': {
        // Keep the pre-intervention count visible at the exact confirmation boundary.
        const empty=type==='flexStacker/empty'
        const count = result.count ?? (empty ? Math.min(p.count??0,prev.count??Infinity) : p.count)
        const overlap=type==='flexStacker/setStoredLabware' ? p.poolOverlapOverride : prev.overlap
        const inventory=empty && !Array.isArray(result.storedLabware)
          ? (prev.inventory??[]).slice(0,count) : recordedStock(layout,
          result.storedLabware ?? result.addedLabware,
          type==='flexStacker/fill' && !result.storedLabware ? prev.inventory ?? [] : [],overlap)
        const duration = show(timing.inventory, { count, inventory, overlap, shuttle:undefined },
          '堆栈库存','Stacker inventory')
        if (interventionKind(c)) seq[seq.length - 1].at = at + duration
        return duration
      }
      case 'unsafe/flexStacker/manualRetrieve': {
        // The placement interval is owned by the scene track. This key
        // coincides with the handoff at its end and adds no second wait.
        const count=prev.count===undefined ? undefined : Math.max(0,prev.count-1)
        const root=layout.wares.get(shuttleCarrier(c))?.instance
        seq.push({...prev,at,count,inventory:prev.inventory?.filter(u=>u.root!==root),shuttle:undefined})
        return 0
      }
      case 'flexStacker/store':
      case 'flexStacker/retrieve': {
        const store = type.endsWith('/store')
        const ware = layout.wares.get(shuttleCarrier(c))
        if (!ware) throw Error(t('缺少堆栈载具记录', 'Missing stacker carrier record'))
        const count = prev.count === undefined ? undefined : prev.count + (store ? 1 : -1)
        const current=prev.inventory?.find(u=>u.root===ware.instance) ?? recordedUnit(layout,result,prev.overlap)
        const remaining=(prev.inventory??[]).filter(u=>u.root!==ware.instance)
        const inventory=store && current ? [current,...remaining] : remaining
        if (store && p.strategy === 'manual')
          return show(timing.manual, { count, inventory, shuttle:undefined }, '手动放入 · 仅更新位置', 'Manual placement · position only')
        return show(shuttleMs, { count, inventory, transferPitch:current?.pitch, shuttle: { at, duration: shuttleMs, reverse: store, instance: ware.instance } },
          store ? '收回载具' : '送出载具', store ? 'Store carrier' : 'Retrieve carrier')
      }
    }
    return undefined
  }

  function sample(ms: number, fallbackRails = initialRails) {
    const modules = new Map<string, ModulePose>()
    for (const [id, seq] of keys) modules.set(id, pose(latest(seq, ms) ?? seq[0], ms))
    return {
      railLights: latest(lights, ms)?.on ?? fallbackRails,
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
  function checkpoint(c:AnalysisCommand) {
    const seq=keys.get(c.params.moduleId), n=seq?.length??0
    const a=lights.length,b=notes.length
    const previous=c.commandType==='setStatusBar'?strip.slice(-6):undefined
    const k=strip.length-(previous?.length??0)
    return ()=>{
      if(seq)seq.length=n
      lights.length=a
      notes.length=b
      if(previous)strip.splice(k,strip.length-k,...previous)
    }
  }
  // Read-only visual history for deterministic numerical display interpolation.
  function history(id: string): readonly ModuleKey[] { return keys.get(id) ?? [] }
  function visualOnly(at:number){
    const note=notes.at(-1)
    return note?.at===at && note.visualOnly
  }
  return { decode, sample, summary, checkpoint, history, visualOnly }
}

export type ModuleTrack = ReturnType<typeof createModuleTrack>
