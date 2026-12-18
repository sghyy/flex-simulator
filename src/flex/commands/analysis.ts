import { validateSequence } from '../runner/runSession.ts'
import { placeObjects, validatePlacement, validateObjectResult, type Placement } from './objectAnalysis.ts'
import { isObjectRequest } from './objects.ts'
import type { Assembly } from '../runtime/assembly.ts'
import type { RunSession } from '../runner/runSession.ts'
import { RunFiles, isFileRequest } from './runFiles.ts'
import type { Flex } from '../api/flex.ts'
import { hardwareTarget } from '../runtime/hardwareTarget.ts'
import { CommandError } from '../engine/errors.ts'
import { bindingSlot, Devices } from '../runtime/devices.ts'
import { hardwareRequirements, planHardware, type RunStrategy } from '../runtime/runSetup.ts'
import { checkData, object, parseRequest, type Data, type DeviceRequest } from './request.ts'
import { pipettePart, requestSupport, translate } from './translate.ts'

type Step = Readonly<{ id:string; request:DeviceRequest; output?:string }>
function fail(reason:string): never { throw new CommandError('InvalidAnalysis',reason) }
function identifier(value:unknown):string {
  if (typeof value!=='string' || !value.trim()) fail('identifier')
  return value
}
function unique(ids:Set<string>,value:unknown) {
  const id=identifier(value)
  if (ids.has(id)) fail('duplicate identifier')
  ids.add(id)
  return id
}
function index(rows:unknown) {
  if (!Array.isArray(rows)) fail('device table')
  const byId=new Map<string,Data>()
  for (const row of rows) {
    if (!object(row)) fail('device')
    const id=identifier(row.id)
    if (byId.has(id)) fail('duplicate device')
    byId.set(id,row)
  }
  return byId
}

// Only consume completed records, never executable source. Results name logical
// objects in this analysis, not live simulator IDs and never new device state.
export function readAnalysis(raw:unknown) {
  checkData(raw,'analysis')
  if (!object(raw) || raw.result!=='ok' || !Array.isArray(raw.errors) || raw.errors.length)
    throw new CommandError('AnalysisNotReady')
  if (raw.robotType!=='OT-3 Standard' || !object(raw.config) || raw.config.protocolType!=='python')
    fail('robot or format')
  const version=raw.config.apiVersion
  if (!Array.isArray(version) || version.length!==2 || version[0]!==2 ||
      !Number.isInteger(version[1]) || version[1]<15 || version[1]>31) fail('API version')
  if (!Array.isArray(raw.commands) || !raw.commands.length) fail('commands')
  if (raw.commandPreconditions!==undefined && (!object(raw.commandPreconditions) ||
      Object.entries(raw.commandPreconditions).some(([k,v])=>k!=='isCameraUsed' || typeof v!=='boolean')))
    fail('preconditions')
  for (const group of ['liquids','liquidClasses','labwareOffsets']) {
    const entries=raw[group]
    if (entries!==undefined && (!Array.isArray(entries) || entries.length))
      throw new CommandError('UnsupportedAnalysisState',group)
  }
  const modules=index(raw.modules), pipettes=index(raw.pipettes)
  const keys=new Set<string>(), ids=new Set<string>(), outputs=new Set<string>()
  const timers=new Set<string>(), loaded=new Set<string>(), files=new Set<string>()
  const objects=index(raw.labware===undefined ? [] : raw.labware)
  const objectIds=new Set<string>()
  const placements:Placement[]=[]
  const moduleSlots=new Map<string,string>()
  const positions:Record<string,string>={}
  const steps:Step[]=[]
  for (const c of raw.commands) {
    if (!object(c) || c.status!=='succeeded' || !object(c.result) || c.error!=null) fail('command status')
    const id=unique(ids,c.id), key=unique(keys,c.key)
    const request=parseRequest({
      commandType:c.commandType, params:c.params,key,
      ...(c.intent!==undefined && {intent:c.intent}),
      ...(c.commandAnnotationIds!==undefined && {commandAnnotationIds:c.commandAnnotationIds}),
    })
    const mode=requestSupport(request.commandType)
    if ((mode!=='session' && mode!=='virtual') || request.commandType.startsWith('simulator/'))
      throw new CommandError('UnsupportedCommand',request.commandType)
    let output:string|undefined
    switch (request.commandType) {
      case 'loadModule': {
        const {location:{slotName},model,moduleId}=request.params
        output=unique(outputs,c.result.moduleId)
        const record=modules.get(output)
        const address=bindingSlot(model,slotName)
        if (!record || !object(record.location) || record.location.slotName!==slotName ||
            record.model!==model || c.result.model!==model || (moduleId!==undefined && moduleId!==output)
            || record.serialNumber!==c.result.serialNumber || Object.hasOwn(positions,address) || (model==='flexStackerModuleV1' && !/^[A-D]3$/.test(slotName))) fail('module binding')
        positions[address]=model
        moduleSlots.set(output,address)
        loaded.add(output)
        break
      }
      case 'loadPipette': {
        const {mount,pipetteName,pipetteId}=request.params
        output=unique(outputs,c.result.pipetteId)
        const record=pipettes.get(output)
        if (!record || record.mount!==mount || record.pipetteName!==pipetteName ||
           (pipetteId!==undefined && pipetteId!==output) || Object.hasOwn(positions,mount)) fail('pipette binding')
        positions[mount]=pipettePart(pipetteName)
        break
      }
      case 'loadLabware':
      case 'loadLid': {
        output=unique(outputs,c.result.labwareId)
        const record=objects.get(output)
        const placement=validatePlacement(request,output,record,c.result)
        const {location}=request.params
        if (typeof location==='object') {
          if ('moduleId' in location && !loaded.has(location.moduleId)) fail('unbound parent module')
          if ('labwareId' in location && !objectIds.has(location.labwareId)) fail('unbound parent object')
          if (request.commandType==='loadLid' &&
              (!('labwareId' in location) || objects.get(location.labwareId)?.lid_id!==output)) fail('lid relationship')
        }
        placements.push(placement)
        objectIds.add(output)
        break
      }
      case 'reloadLabware':
        if (!objectIds.has(request.params.labwareId) || request.params.labwareId!==c.result.labwareId ||
            c.result.offsetId!=null) fail('reload binding')
        break
      case 'createCSV': {
        // The offline analyzer can return an empty file ID. It has meaning only
        // within one analysis, and two such IDs are ambiguous.
        const fileId=c.result.fileId
        if (typeof fileId!=='string' || files.has(fileId) || outputs.has(fileId) ||
            c.result.columns!==request.params.columns) fail('file binding')
        files.add(fileId)
        output=fileId
        outputs.add(fileId)
        break
      }
      case 'csvWriteRow':
        if (!files.has(request.params.fileId)) fail('unbound file')
        break
      case 'createTimer':
        output=unique(outputs,c.result.task_id)
        if (c.result.time!==request.params.time) fail('timer result')
        timers.add(output)
        break
      case 'waitForTasks': {
        const actual=c.result.task_ids, wanted=request.params.task_ids
        if (!Array.isArray(actual) || actual.length!==wanted.length ||
            wanted.some((v,i)=>!timers.has(v) || actual[i]!==v)) fail('timer binding')
        break
      }
      default:
        if ('moduleId' in request.params && !loaded.has(identifier(request.params.moduleId))) fail('unbound module')
    }
    steps.push(Object.freeze({id,request,...(output!==undefined && {output})}))
  }
  if (objects.size!==objectIds.size) fail('unreferenced labware')
  const requestsById=new Map(placements.map(item=>[item.id,item.request]))
  for (const [id,record] of objects) {
    if (record.lid_id==null) continue
    const lid=requestsById.get(identifier(record.lid_id))
    if (lid?.commandType!=='loadLid' || typeof lid.params.location!=='object' ||
        !('labwareId' in lid.params.location) || lid.params.location.labwareId!==id) fail('invalid lid')
  }
  if (modules.size+pipettes.size+objectIds.size!==outputs.size-timers.size-files.size) fail('unreferenced hardware')
  const camera=steps.some(s=>s.request.commandType==='captureImage')
  if (object(raw.commandPreconditions) && raw.commandPreconditions.isCameraUsed!==undefined &&
      raw.commandPreconditions.isCameraUsed!==camera) fail('camera precondition')
  const target=hardwareTarget(positions,undefined,'dependencies')
  const source=Object.freeze({
    target,camera,apiVersion:version.join('.'),steps:Object.freeze(steps),
    placements:Object.freeze(placements),moduleSlots:Object.freeze(Object.fromEntries(moduleSlots)),
  })
  if (placements.length) {
    const preview=new Devices()
    preview.reconcile(placeObjects(planHardware({},target),placements,moduleSlots).next)
    const ids=new Map<string,string>()
    for (const [i,{request,output}] of steps.entries()) {
      if (request.commandType!=='loadModule' && !isObjectRequest(request)) continue
      const command=translate(resolve(request,ids),preview,true)
      const id=identifier(command.id)
      if (output!==undefined) ids.set(output,id)
      if (isObjectRequest(request)) validateObjectResult(preview,id,raw.commands[i].result,ids)
    }
  }
  return source
}

function resolve(request:DeviceRequest, ids:Map<string,string>):DeviceRequest {
  const lookup=(id:string)=>ids.get(id) ?? fail('unbound result')
  if (request.commandType==='loadModule' && request.params.moduleId!==undefined) {
    const {moduleId:_,...params}=request.params
    return parseRequest({...request,params})
  }
  if (request.commandType==='loadPipette' && request.params.pipetteId!==undefined) {
    const {pipetteId:_,...params}=request.params
    return parseRequest({...request,params})
  }
  if (request.commandType==='reloadLabware')
    return parseRequest({...request,params:{labwareId:lookup(request.params.labwareId)}})
  if (request.commandType==='loadLabware' || request.commandType==='loadLid') {
    const params:Data={...request.params}
    delete params.labwareId
    const parent=request.params.location
    if (typeof parent==='object') {
      if ('moduleId' in parent) params.location={moduleId:lookup(parent.moduleId)}
      if ('labwareId' in parent) params.location={labwareId:lookup(parent.labwareId)}
    }
    return parseRequest({...request,params})
  }
  if (request.commandType==='csvWriteRow')
    return parseRequest({...request,params:{...request.params,fileId:lookup(request.params.fileId)}})
  if (request.commandType==='waitForTasks')
    return parseRequest({...request,params:{task_ids:request.params.task_ids.map(lookup)}})
  if (request.commandType!=='loadModule' && 'moduleId' in request.params)
    return parseRequest({...request,params:{...request.params,moduleId:lookup(identifier(request.params.moduleId))}})
  return request
}

export type Analysis = ReturnType<typeof readAnalysis>
export function previewAnalysis(initial:Assembly,source:Analysis,canCapture=false) {
  if (source.camera && !canCapture) throw new CommandError('CameraUnavailable')
  // Check all references, options and model families on a detached tree before
  // a simulation layout can be installed or an earlier light/home can run.
  const preview=new Devices()
  const planned=placeObjects(planHardware(initial,source.target),
    source.placements,new Map(Object.entries(source.moduleSlots)))
  preview.reconcile(planned.next)
  const previewIds=new Map<string,string>()
  const files=new RunFiles()
  for (const {request,output} of source.steps) {
    const local=resolve(request,previewIds)
    const command=translate(local,preview,true)
    if (isFileRequest(local)) {
      const receipt=files.execute(local)
      if (output!==undefined && 'fileId' in receipt) previewIds.set(output,String(receipt.fileId))
    } else if (output!==undefined) previewIds.set(output,command.id ?? output)
  }
  return planned
}

export type SequenceStep=Readonly<{id?:string; request:DeviceRequest; output?:string}>
// Both the on-device runner and headless analysis submission use exactly this
// loop. A screen can observe a boundary, never reorder or synthesize commands.
export async function runSequence(session:RunSession,steps:readonly SequenceStep[],onStep?:(index:number)=>void) {
  const sequence=validateSequence(steps)
  return session.runDevice(async()=>{
    const ids=new Map<string,string>()
    for (const [index,{id,request,output}] of sequence.entries()) {
      if (!session.active) throw new CommandError('RunClosed')
      const live=id===undefined ? request : resolve(request,ids)
      onStep?.(index)
      const result=await session.submit(live,id)
      if (output!==undefined) ids.set(output,identifier(result))
    }
    return Object.freeze(Object.fromEntries(ids))
  })
}

export async function prepareAnalysis(flex:Flex,raw:unknown,strategy:RunStrategy='verify') {
  const source=readAnalysis(raw)
  const initial=flex.assembly
  if (strategy!=='verify' && strategy!=='simulate') throw new CommandError('InvalidRunStrategy')
  if (flex.engine.blocked) throw new CommandError('DeviceBusy')
  const plan=previewAnalysis(initial,source,!!flex.frameCapture)
  if (!plan.ready) {
    if (strategy==='verify') {
      flex.invalidatePreparation()
      return Object.freeze({ready:false as const,strategy,changes:plan.changes,changed:false as const})
    }
    await flex.applyProtocolLayout(initial,plan.next)
  }
  const prepared=await flex.prepareRun(hardwareRequirements(plan.next,true),'verify',plan.next)
  if (!prepared.ready) throw new CommandError('StaleLayout')
  const {session}=prepared
  return Object.freeze({ready:true as const,session,strategy,changes:plan.changes,changed:!plan.ready,
    source,run:()=>runSequence(session,source.steps)})
}
