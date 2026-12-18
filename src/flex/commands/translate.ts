import {objectCommands,resolveObject} from './objects.ts'
import { frameOptions } from './capture.ts'
import {fileCommands} from './runFiles.ts'
import type { Command } from '../hardware/plan.ts'
import { CommandError } from '../engine/errors.ts'
import type { Device, Devices } from '../runtime/devices.ts'
import { commandCapability } from '../core/capabilities.ts'
import type { DeviceRequest } from './request.ts'

export const bindings = ['loadModule','loadPipette',...objectCommands] as const
const foreground = [
  'home','retractAxis','identifyModule','comment','setRailLights','setStatusBar','waitForDuration','createTimer','waitForTasks',
  'simulator/openDoor','simulator/closeDoor','robot/openGripperJaw','robot/closeGripperJaw',
  'robot/moveAxesTo','robot/moveAxesRelative',
  'thermocycler/openLid','thermocycler/closeLid',
  'heaterShaker/openLabwareLatch','heaterShaker/closeLabwareLatch',
  'absorbanceReader/openLid','absorbanceReader/closeLid',
  'temperatureModule/setTargetTemperature','temperatureModule/deactivate','temperatureModule/waitForTemperature',
  'heaterShaker/setTargetTemperature','heaterShaker/waitForTemperature','heaterShaker/deactivateHeater',
  'heaterShaker/setShakeSpeed','heaterShaker/setAndWaitForShakeSpeed','heaterShaker/deactivateShaker',
  'thermocycler/setTargetBlockTemperature','thermocycler/setTargetLidTemperature',
  'thermocycler/waitForBlockTemperature','thermocycler/waitForLidTemperature',
  'thermocycler/deactivateBlock','thermocycler/deactivateLid','vacuumModule/openVent','vacuumModule/closeVent',
  'vacuumModule/stopVacuum',
] as const satisfies readonly DeviceRequest['commandType'][]
const names = new Set<string>(foreground)
export function requestSupport(name: string) {
  const entry = commandCapability(name)
  if (!entry) return 'unknown'
  if (entry.origin !== 'schema' && !names.has(name)) return 'source-only'
  if (entry.status === 'internal' || entry.status === 'not-applicable') return entry.status
  if (name==='captureImage' || entry.canonical === 'waitForResume' || [...bindings,...fileCommands].some(k => k === name)) return 'session'
  return names.has(name) ? 'virtual' : 'indexed'
}

function unsupported(name: string): never { throw new CommandError('UnsupportedCommandOption',name) }
function milliseconds(sec: number) {
  if (!Number.isFinite(sec) || sec < 0 || sec*1000 > Number.MAX_SAFE_INTEGER) throw new CommandError('InvalidDuration')
  return sec*1000
}
function visibleAxis(axis: string) {
  if (axis === 'leftZ' || axis === 'rightZ' || axis === 'extensionZ') return axis
  return unsupported(axis)
}

const family:Readonly<Record<string,string>>={
  thermocyclerModuleV2:'thermocycler', heaterShakerModuleV1:'heaterShaker',
  absorbanceReaderV1:'absorbanceReader', temperatureModuleV2:'temperatureModule',
  vacuumModuleV1:'vacuumModule', flexStackerModuleV1:'flexStacker',
}
const pipetteParts: Readonly<Record<string,string>> = {
  p50_single_flex:'single50', p1000_single_flex:'single1000',
  p50_multi_flex:'eight50', p1000_multi_flex:'eight1000',
  p200_96:'head200', p1000_96:'head1000',
}
export function pipettePart(name:string): string {
  if (!Object.hasOwn(pipetteParts,name)) unsupported(name)
  return pipetteParts[name]
}

export function installedDevice(devices: Devices, request: DeviceRequest): Device {
  if (request.commandType === 'loadModule') {
    if(request.params.moduleId!==undefined) unsupported('moduleId')
    const {model, location} = request.params
    const slot = location.slotName
    // Flex mounts a stacker on column 3. Its public address is column 4.
    const carrier=devices.at(slot)
    const module = devices.blockAt(slot)?.model===model ? devices.blockAt(slot) : carrier
    if (module?.definition?.kind !== 'module' || module.model !== model) throw new CommandError('ModuleNotLoadedError',slot)
    return module
  }
  if (request.commandType === 'loadPipette') {
    const {pipetteName, mount, liquidPresenceDetection, tipOverlapNotAfterVersion} = request.params
    if (request.params.pipetteId!==undefined) unsupported('pipetteId')
    if (liquidPresenceDetection || tipOverlapNotAfterVersion != null) unsupported('pipette options')
    const tool = devices.at(mount)
    const type = tool?.definition
    if (type?.kind !== 'pipette' || !tool || tool.part !== pipettePart(pipetteName))
      throw new CommandError('PipetteNotLoadedError',mount)
    return tool
  }
  throw new CommandError('InvalidBinding')
}

// The wire names are checked against the pinned schema before conversion.
// Flat fields only live between this boundary and the existing motion planner.
export function translate(request: DeviceRequest, devices: Devices, inSession: boolean): Command {
  const commandType = request.commandType === 'pause' ? 'waitForResume' : request.commandType
  if ('intent' in request && request.intent !== undefined && request.intent !== 'protocol') unsupported('intent')
  const kind = requestSupport(commandType)
  if (kind === 'session' && !inSession) throw new CommandError('RunNotStarted')
  if (kind !== 'session' && kind !== 'virtual') throw new CommandError('UnsupportedCommand',commandType)
  const out: Command = request.key === undefined ? {commandType} : {commandType,key:request.key}
  switch (request.commandType) {
    case 'captureImage': frameOptions(request); break
    case 'createCSV': case 'csvWriteRow': break
    case 'loadLabware': case 'loadLid': case 'reloadLabware':
      out.id=resolveObject(devices,request).id
      break
    case 'loadModule': case 'loadPipette':
      out.id = installedDevice(devices,request).id
      break
    case 'home':
      if (request.params.axes) out.homeAxes = request.params.axes.map(a => a === 'x' || a === 'y' ? a : visibleAxis(a))
      if (request.params.skipIfMountPositionOk) out.skipIfMountPositionOk = request.params.skipIfMountPositionOk
      break
    case 'retractAxis': out.axis = visibleAxis(request.params.axis); break
    case 'identifyModule': {
      const {moduleId,model,start,color}=request.params
      const module=devices.byId(moduleId)
      if (module?.definition?.kind!=='module') throw new CommandError('ModuleNotLoadedError')
      if (module.model!==model) throw new CommandError('WrongModuleTypeError')
      if (model!=='flexStackerModuleV1' && model!=='vacuumModuleV1') unsupported(model)
      Object.assign(out,{id:moduleId,model,start,...(color!==undefined && {color})})
      break
    }
    case 'setStatusBar': out.animation = request.params.animation; break
    case 'setRailLights': out.on = request.params.on; break
    case 'comment': case 'pause': case 'waitForResume': out.message = request.params.message; break
    case 'waitForDuration':
      out.durationMs = milliseconds(request.params.seconds)
      if (request.params.message !== undefined) out.message = request.params.message
      break
    case 'createTimer':
      if (request.params.task_id != null) unsupported('task_id')
      out.durationMs = milliseconds(request.params.time)
      break
    case 'waitForTasks': out.taskIds = request.params.task_ids; break
    case 'simulator/openDoor': case 'simulator/closeDoor': break
    case 'robot/openGripperJaw': case 'robot/closeGripperJaw':
      if (Object.keys(request.params).length) unsupported('jaw options')
      out.id = devices.at('extension')?.id
      if (!out.id) throw new CommandError('GripperNotAttached')
      break
    case 'robot/moveAxesTo': case 'robot/moveAxesRelative': {
      if ('critical_point' in request.params && request.params.critical_point != null) unsupported('critical_point')
      const entries=Object.entries(request.params.axis_map)
      if (!entries.length || entries.some(([axis])=>axis!=='x' && axis!=='y')) unsupported('axis_map')
      out.axes = Object.freeze(Object.fromEntries(entries.map(([axis,v])=>[axis.toUpperCase(),v])))
      if (request.params.speed !== undefined) out.speed=request.params.speed
      break
    }
    default: {
      const p=request.params
      if (!('moduleId' in p) || typeof p.moduleId !== 'string' || !p.moduleId)
        throw new CommandError('ModuleNotLoadedError')
      const module=devices.byId(p.moduleId)
      if (module?.definition?.kind !== 'module') throw new CommandError('ModuleNotLoadedError')
      if (!commandType.startsWith(family[module.model]+'/')) throw new CommandError('WrongModuleTypeError')
      out.id=p.moduleId
      for (const [k,v] of Object.entries(p)) {
        if (k === 'moduleId') continue
        if (k === 'rpm' || (k === 'celsius' && !commandType.includes('/waitFor'))) out.value = v as number
        else unsupported(k)
      }
    }
  }
  return out
}
