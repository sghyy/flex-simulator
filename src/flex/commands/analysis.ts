import type { Assembly } from '../runtime/assembly.ts'
import type { RunSession } from '../runner/runSession.ts'
import { RunFiles, isFileRequest } from './runFiles.ts'
import type { Flex } from '../api/flex.ts'
import { hardwareTarget } from '../runtime/hardwareTarget.ts'
import { CommandError } from '../engine/errors.ts'
import { Devices } from '../runtime/devices.ts'
import { planHardware, type RunStrategy } from '../runtime/runSetup.ts'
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
  for (const group of ['labware','liquids','liquidClasses','labwareOffsets']) {
    const entries=raw[group]
    if (entries!==undefined && (!Array.isArray(entries) || entries.length))
      throw new CommandError('UnsupportedAnalysisState',group)
  }
  const modules=index(raw.modules), pipettes=index(raw.pipettes)
  const keys=new Set<string>(), ids=new Set<string>(), outputs=new Set<string>()
  const timers=new Set<string>(), loaded=new Set<string>(), files=new Set<string>()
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
        if (!record || !object(record.location) || record.location.slotName!==slotName ||
            record.model!==model || c.result.model!==model || (moduleId!==undefined && moduleId!==output)
            || record.serialNumber!==c.result.serialNumber || Object.hasOwn(positions,slotName)) fail('module binding')
        positions[slotName]=model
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
  if (modules.size+pipettes.size!==outputs.size-timers.size-files.size) fail('unreferenced hardware')
  const camera=steps.some(s=>s.request.commandType==='captureImage')
  if (object(raw.commandPreconditions) && raw.commandPreconditions.isCameraUsed!==undefined &&
      raw.commandPreconditions.isCameraUsed!==camera) fail('camera precondition')
  const target=hardwareTarget(positions,undefined,'dependencies')
  return Object.freeze({target,camera,apiVersion:version.join('.'),steps:Object.freeze(steps)})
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
  const planned=planHardware(initial,source.target)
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
export function runSequence(session:RunSession,steps:readonly SequenceStep[],onStep?:(index:number)=>void) {
  return session.runDevice(async()=>{
    const ids=new Map<string,string>()
    for (const [index,{id,request,output}] of steps.entries()) {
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
  previewAnalysis(initial,source,!!flex.frameCapture)
  const prepared=await flex.prepareRun(source.target,strategy,initial)
  if (!prepared.ready) return prepared
  const {session,changes,changed}=prepared
  return Object.freeze({ready:true as const,session,strategy,changes,changed,source,run:()=>runSequence(session,source.steps)})
}
