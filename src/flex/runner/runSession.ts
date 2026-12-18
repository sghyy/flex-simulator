import {isObjectRequest, objectReceipt, resolveObject} from '../commands/objects.ts'
import {RunFrames,type FrameProvider} from '../commands/capture.ts'
import { RunFiles, fileCommands, isFileRequest } from '../commands/runFiles.ts'
import { parseRequest, type DeviceRequest } from '../commands/request.ts'
import { translate, bindings } from '../commands/translate.ts'
import type { Owner } from '../sessions/access.ts'
import { CommandError, supportedCommands, type Command, type Engine } from '../engine/engine.ts'
import type { ProtocolContext } from '../api/flex.ts'
import type { Device } from '../runtime/devices.ts'

export const sessionCommands = Object.freeze(['waitForResume','captureImage', ...bindings,...fileCommands])
export type RunStatus =
  | 'ready'
  | 'running'
  | 'waiting'
  | 'paused'
  | 'stopping'
  | 'finishing'
  | 'completed'
  | 'stopped'
  | 'failed'
  | 'stale'
export type CommandRecord = Readonly<{
  id: string
  runId: string
  source: 'protocol' | 'replay' | 'analysis'
  request?: DeviceRequest
  sourceId?: string
  command: Readonly<Command>
  status: 'queued' | 'running' | 'succeeded' | 'cancelled' | 'failed'
  queuedMs: number
  startedMs?: number
  endedMs?: number
  receipt?: Readonly<Record<string,unknown>>
  result?: string
  error?: string
}>
type Entry = { committed?: {result?:string;receipt?:Readonly<Record<string,unknown>>}; index: number; resolve: (value: string | undefined) => void; reject: (reason: Error) => void }
type Binding = Readonly<{ bindingId: string; instanceId: string; position: string }>
type Completion = { resolve: () => void; reject: (error: Error) => void }

let sequence = 0
const terminal = new Set<RunStatus>(['completed', 'stopped', 'failed', 'stale'])

// protocol_engine/commands/command.py (10.1.0) scopes keys to a run. Keys
// match a logical step across runs, independently of the executed command ID.
const identifier = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
export function validateSequence<T extends { id?: string; request: DeviceRequest; output?: string }>(
  steps: readonly T[],
): readonly Readonly<T>[] {
  if (!Array.isArray(steps) || !steps.length) throw new CommandError('InvalidAnalysis')
  const keys = new Set<string>(), ids = new Set<string>(), outputs = new Set<string>()
  const sequence: Readonly<T>[] = []
  for (const step of steps) {
    const request = parseRequest(step?.request)
    const { id, output } = step
    const { key } = request
    if (key !== undefined) {
      if (!identifier(key) || keys.has(key)) throw new CommandError('InvalidAnalysis', 'command key')
      keys.add(key)
    }
    if (id !== undefined) {
      if (!identifier(id) || ids.has(id)) throw new CommandError('InvalidAnalysis', 'command ID')
      ids.add(id)
    }
    if (output !== undefined) {
      // An offline createCSV analysis may use one empty file ID.
      if ((!identifier(output) && !(output === '' && request.commandType === 'createCSV')) || outputs.has(output))
        throw new CommandError('InvalidAnalysis', 'result ID')
      outputs.add(output)
    }
    sequence.push(Object.freeze({ ...step, request }))
  }
  return Object.freeze(sequence)
}

function invalidReplay(reason: string): never {
  throw new CommandError('InvalidReplay', reason)
}

// The request and its normalized record must agree even when keys in a
// persisted object are serialized in a different order.
function sameFields(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return false
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .every((key) => sameFields(Reflect.get(a, key), Reflect.get(b, key)))
}

// One run owns the device from start through cleanup. A temporarily empty
// queue is not an end-of-input signal: only finish() closes the producer.
export class RunSession {
  private owner?: Owner
  readonly id = 'run-' + ++sequence
  readonly revision: number
  private readonly buildContext?: (session: RunSession) => ProtocolContext
  private apiContext?: ProtocolContext
  get context() {
    if (!this.buildContext) throw new CommandError('ProtocolContextUnavailable')
    return this.apiContext ??= this.buildContext(this)
  }
  private readonly engine: Engine
  private phase: RunStatus = 'ready'
  private records: CommandRecord[] = []
  private keys = new Set<string>()
  private sourceIds = new Set<string>()
  private readonly frames:RunFrames
  get capturedImages() { return this.frames.snapshot() }
  private readonly files = new RunFiles()
  get outputFiles() { return this.files.snapshot() }
  private queue: Entry[] = []
  private current?: Entry
  private waiter?: Completion
  private ending?: Completion
  private sealed = false
  private error?: Error
  private bindingsById = new Map<string, Binding>()
  private listeners = new Set<() => void>()
  private interrupt?: (error: Error) => void
  constructor(engine: Engine, context?: (session: RunSession) => ProtocolContext, capture?:FrameProvider) {
    this.frames=new RunFrames(capture)
    this.engine = engine
    this.revision = engine.revision
    this.buildContext = context
  }
  get ready() {
    return this.status === 'ready'
  }
  get status(): RunStatus {
    if (this.phase === 'ready' && this.engine.revision !== this.revision) return 'stale'
    return this.phase
  }
  get active() {
    return !this.done && !this.ready
  }
  get done() {
    return terminal.has(this.status)
  }
  get history(): readonly CommandRecord[] {
    return this.records.slice()
  }
  get bindings(): readonly Binding[] {
    return [...this.bindingsById.values()]
  }
  get failure() {
    return this.error
  }
  get prompt() {
    return this.waiter && this.current ? this.records[this.current.index].command.message : undefined
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private notify() {
    for (const fn of this.listeners) {
      try {
        fn()
      } catch (err) {
        console.error('Run observer failed', err)
      }
    }
  }
  invalidate() {
    if (this.active) throw new CommandError('DeviceBusy')
    if (this.phase === 'ready') {
      this.phase = 'stale'
      this.notify()
    }
  }
  bind(item: Device, position: string) {
    if (this.done || this.sealed || !item.valid) throw new CommandError('RunClosed')
    if (this.engine.devices.byId(item.id) !== item) throw new CommandError('StaleBinding')
    const mount=item.bindingSlot
    if (position!==mount) throw new CommandError('StaleBinding')
    return this.register(item,position)
  }
  private register(item:Device,position:string) {
    let b = this.bindingsById.get(item.id)
    if (!b) {
      b = Object.freeze({
        bindingId: this.id + '-binding-' + (this.bindingsById.size + 1),
        instanceId: item.id,
        position,
      })
      this.bindingsById.set(item.id, b)
    }
    return b
  }
  private begin() {
    if (this.status === 'stale') throw new CommandError('StaleLayout')
    if (!this.ready) throw new CommandError('RunAlreadyStarted')
    this.owner = this.engine.reserve(this.id, this.revision)
    this.phase = 'running'
    this.notify()
    if (this.done) throw this.error ?? new CommandError('RunClosed')
  }
  start() {
    const context = this.context
    this.begin()
    return context
  }
  async run<T>(producer: (context: ProtocolContext) => Promise<T> | T) {
    const context = this.context
    return this.runDevice(() => producer(context))
  }
  // The operator and recorded commands never need a scripting context.
  async runDevice<T>(producer: () => Promise<T> | T) {
    this.begin()
    try {
      const interrupted = new Promise<never>((_, reject) => {
        this.interrupt = reject
      })
      const value = await Promise.race([Promise.resolve().then(() => {
        if (!this.active) throw this.error ?? new CommandError('RunClosed')
        return producer()
      }), interrupted])
      await this.finish()
      return value
    } catch (reason) {
      const error = reason instanceof Error ? reason : new Error(String(reason))
      if (!this.done) this.terminate('failed', error)
      throw error
    } finally {
      this.interrupt = undefined
    }
  }
  private binding(
    command: Command,
    request: DeviceRequest | undefined,
    bound: Pick<ReadonlySet<string>, 'has'>,
  ) {
    const tree=this.engine.devices
    const device=command.id && tree.byId(command.id)
    if (!device || !request) throw new CommandError('StaleBinding')
    let receipt:Readonly<Record<string,unknown>>
    if (isObjectRequest(request)) {
      if (resolveObject(tree,request)!==device) throw new CommandError('StaleBinding')
      if (request.commandType==='reloadLabware') {
        if (!bound.has(device.id)) throw new CommandError('LabwareNotLoadedError')
      } else {
        const location=request.params.location
        if (typeof location==='object') {
          const parent='labwareId' in location ? location.labwareId : 'moduleId' in location ? location.moduleId : undefined
          if (parent!==undefined && !bound.has(parent)) throw new CommandError('InvalidParent')
        }
      }
      receipt=objectReceipt(tree,device)
    } else {
      if (device.definition?.kind !== (command.commandType==='loadModule' ? 'module' : 'pipette'))
        throw new CommandError('StaleBinding')
      receipt=Object.freeze(command.commandType==='loadModule'
        ? {moduleId:device.id,model:device.model} : {pipetteId:device.id})
    }
    const slot=device.bindingSlot
    return { device, slot, receipt }
  }

  // Validate all references before the first effect. A bad tail must not
  // apply earlier lamp changes or leave partially written files behind.
  private validateReplay(source: readonly CommandRecord[]) {
    const keys = new Set<string>(), sourceIds = new Set<string>(), timers = new Set<string>()
    const files = new Map<string, string>(), snapshots = new Set<string>()
    const bound = new Set<string>()
    const scratch = new RunFiles()
    let previous = 0
    for (const row of source) {
      if (!row || typeof row !== 'object') invalidReplay('record')
      const { command, request, sourceId, result, receipt, startedMs, endedMs, queuedMs } = row
      if (!command || !identifier(command.commandType) || !identifier(row.runId) ||
          row.runId !== source[0].runId || row.status !== 'succeeded' || row.error !== undefined ||
          !['protocol', 'analysis', 'replay'].includes(row.source))
        invalidReplay('command status')
      if (startedMs === undefined || endedMs === undefined ||
          ![startedMs, endedMs, queuedMs].every(Number.isFinite) || queuedMs < 0 ||
          startedMs < previous || startedMs < queuedMs || endedMs < startedMs) invalidReplay('time order')
      previous = endedMs
      if (command.key !== undefined) {
        if (!identifier(command.key) || keys.has(command.key)) invalidReplay('command key')
        keys.add(command.key)
      }
      if (row.source === 'analysis' && (!sourceId || !request)) invalidReplay('analysis source')
      if (sourceId !== undefined) {
        if (!identifier(sourceId) || sourceIds.has(sourceId)) invalidReplay('source ID')
        sourceIds.add(sourceId)
      }
      const binding = bindings.some((kind) => kind === command.commandType)
      if (request) {
        const normalized = translate(parseRequest(request), this.engine.devices, true)
        if (request.key === undefined && command.key !== undefined) normalized.key = command.key
        if (!sameFields(command, normalized)) invalidReplay('request and command disagree')
      } else if (binding || (command.commandType !== 'waitForResume' && !supportedCommands.includes(command.commandType)))
        invalidReplay('missing or unknown request')
      if (binding) {
        const expected = this.binding(command, request, bound)
        if (expected.device.id !== result || !sameFields(expected.receipt, receipt)) invalidReplay('binding result')
        bound.add(expected.device.id)
      } else if (command.id !== undefined && !this.engine.devices.byId(command.id)) {
        throw new CommandError('StaleBinding')
      }
      if (request?.commandType === 'captureImage') {
        if (!this.frames.available) throw new CommandError('CameraUnavailable')
        const name = request.params.fileName ?? 'view-' + (snapshots.size + 1) + '.png'
        if (snapshots.has(name) || result !== row.id + '-image' || receipt?.fileId !== result)
          invalidReplay('capture binding')
        snapshots.add(name)
      }
      if (request?.commandType === 'createCSV') {
        if (!identifier(result) || files.has(result) || receipt?.fileId !== result ||
            receipt.columns !== request.params.columns) invalidReplay('file binding')
        files.set(result, scratch.execute(request).fileId)
      }
      if (request?.commandType === 'csvWriteRow') {
        const fileId = files.get(request.params.fileId)
        if (!fileId) throw new CommandError('CSVFileNotFoundError')
        scratch.execute({ ...request, params: { ...request.params, fileId } })
      }
      if (command.commandType === 'setRailLights' && (typeof command.on !== 'boolean' || command.id !== undefined))
        invalidReplay('light state')
      if ((command.commandType === 'waitForDuration' || command.commandType === 'createTimer') &&
          (command.durationMs === undefined || command.durationMs < 0 || !Number.isFinite(command.durationMs)))
        invalidReplay('duration')
      if (command.commandType === 'createTimer' || receipt?.task_id !== undefined) {
        if (!identifier(result) || timers.has(result) || receipt?.task_id !== result)
          invalidReplay('timer binding')
        if (command.commandType === 'createTimer') {
          if (receipt.time !== command.durationMs! / 1000) invalidReplay('timer duration')
        } else if (!command.id || binding) invalidReplay('timer source')
        timers.add(result)
      }
      if (command.commandType === 'waitForTasks') {
        if (!Array.isArray(command.taskIds) || command.taskIds.some((id) => !timers.has(id)))
          throw new CommandError('UnboundTimer')
        if (!sameFields(receipt?.task_ids, command.taskIds)) invalidReplay('timer receipt')
      }
    }
    if (source.some((row, i) => row.id !== row.runId + '-' + (i + 1))) invalidReplay('command order')
  }

  async replay(records: readonly CommandRecord[]) {
    if (!Array.isArray(records) || !records.length) invalidReplay('empty history')
    const source: readonly CommandRecord[] = structuredClone(records)
    return this.runDevice(async () => {
      this.validateReplay(source)
      const timers = new Map<string, string>(), files = new Map<string, string>()
      for (const { command, result, request, sourceId } of source) {
        const taskIds = command.taskIds?.map((id) => {
          const next = timers.get(id)
          if (!next) throw new CommandError('UnboundTimer')
          return next
        })
        let live = request
        if (request?.commandType === 'waitForTasks' && taskIds)
          live = { ...request, params: { ...request.params, task_ids: taskIds } }
        if (request?.commandType === 'csvWriteRow') {
          const fileId = files.get(request.params.fileId)
          if (!fileId) throw new CommandError('CSVFileNotFoundError')
          live = { ...request, params: { ...request.params, fileId } }
        }
        if (live) live = parseRequest(live)
        const next = live ? translate(live, this.engine.devices, true) : { ...command, ...(taskIds && { taskIds }) }
        if (next.key === undefined && command.key !== undefined) next.key = command.key
        if (next.id !== command.id) throw new CommandError('StaleBinding')
        const value = await this.enqueue(next, 'replay', live, sourceId)
        if (value && result && request?.commandType === 'createCSV') files.set(result, value)
        if (value && result && this.engine.clock.task(value)?.runId === this.id) timers.set(result, value)
      }
    })
  }
  submit(input: DeviceRequest, sourceId?: string): Promise<string | undefined> {
    // Return the observed queue promise itself. An async wrapper would create
    // a second unobserved rejection when stop() cancels several submissions.
    try {
      const request = parseRequest(input)
      const command = translate(request,this.engine.devices,true)
      return this.enqueue(command,sourceId === undefined ? 'protocol' : 'analysis',request,sourceId)
    } catch (error) {
      return Promise.reject(error)
    }
  }
  execute(command: Command, source: 'protocol' | 'replay' = 'protocol') {
    if (Object.hasOwn(command,'params')) return this.submit(command as unknown as DeviceRequest)
    return this.enqueue(command,source)
  }
  private enqueue(command: Command, source: CommandRecord['source'], request?: DeviceRequest, sourceId?: string): Promise<string | undefined> {
    if (!this.active || this.sealed)
      return Promise.reject(new CommandError(this.ready ? 'RunNotStarted' : 'RunClosed'))
    const payload = structuredClone(command)
    // The pinned command index maps the legacy pause name to waitForResume.
    if (payload.commandType === 'pause') payload.commandType = 'waitForResume'
    if (Array.isArray(payload.frames)) { payload.frames.forEach(Object.freeze); Object.freeze(payload.frames) }
    if (payload.axes) Object.freeze(payload.axes)
    if (payload.homeAxes) Object.freeze(payload.homeAxes)
    if (Array.isArray(payload.taskIds)) Object.freeze(payload.taskIds)
    const index = this.records.length
    const id = this.id + '-' + (index + 1)
    if (payload.key === undefined) {
      // state/commands.py falls back to the command ID if there is no request hash.
      payload.key = id
      while (this.keys.has(payload.key)) payload.key += '-generated'
    }
    if (!identifier(payload.key) || this.keys.has(payload.key))
      return Promise.reject(new CommandError('InvalidCommand', 'command key'))
    if (sourceId !== undefined && (!identifier(sourceId) || this.sourceIds.has(sourceId)))
      return Promise.reject(new CommandError('InvalidCommand', 'source ID'))
    this.keys.add(payload.key)
    if (sourceId !== undefined) this.sourceIds.add(sourceId)
    this.records.push(
      Object.freeze({
        id,
        runId: this.id,
        command: Object.freeze(payload),
        ...(request && { request }),
        ...(sourceId && { sourceId }),
        source,
        status: 'queued',
        queuedMs: this.engine.now,
      }),
    )
    const result = new Promise<string | undefined>((resolve, reject) => {
      this.queue.push({ index, resolve, reject })
    })
    // A stop may reject a later queued command while the producer awaits the first.
    void result.catch(() => {})
    this.pump()
    return result
  }
  private update(entry: Entry, fields: Partial<CommandRecord>) {
    this.records[entry.index] = Object.freeze({ ...this.records[entry.index], ...fields })
  }
  private pump() {
    if (this.phase !== 'running' || this.current) return
    const entry = this.queue.shift()
    if (!entry) {
      if (this.sealed) this.complete()
      return
    }
    this.current = entry
    this.update(entry, { status: 'running', startedMs: this.engine.now })
    const { command, request } = this.records[entry.index]
    let work: Promise<string | undefined>
    if (request?.commandType==='captureImage') {
      const id=this.records[entry.index].id+'-image'
      work=this.frames.capture(request,id,()=>this.current===entry,receipt=>{
        entry.committed={result:id,receipt}
      })
    } else if (request && isFileRequest(request)) {
      try {
        const receipt=this.files.execute(request)
        const result='fileId' in receipt ? String(receipt.fileId) : undefined
        entry.committed={result,receipt}
        work=Promise.resolve(result)
      } catch (error) { work=Promise.reject(error) }
    } else if (bindings.some(type => type === command.commandType)) {
      try {
        const { device, slot, receipt } = this.binding(command, request, this.bindingsById)
        this.register(device,slot)
        entry.committed={result:device.id,receipt}
        work=Promise.resolve(device.id)
      } catch (error) { work=Promise.reject(error) }
    } else if (command.commandType === 'waitForResume') {
      this.phase = 'waiting'
      work = new Promise<void>((resolve, reject) => {
        this.waiter = { resolve, reject }
      }).then(() => undefined)
    } else work = this.engine.execute(command, this.owner!)
    this.notify()
    void work.then(
      (result) => {
        if (this.current !== entry) return
        this.current = undefined
        const receipt=entry.committed?.receipt ?? (command.commandType==='waitForResume'
          ? Object.freeze({}) : this.engine.committed(command)?.receipt)
        this.update(entry, { status: 'succeeded', result, ...(receipt && {receipt}), endedMs: this.engine.now })
        entry.resolve(result)
        this.notify()
        this.pump()
      },
      (error) => {
        if (this.current !== entry) return
        this.current = undefined
        this.update(entry, { status: 'failed', error: error.name, endedMs: this.engine.now })
        entry.reject(error)
        this.terminate('failed', error)
      },
    )
  }
  pause() {
    if (this.phase !== 'running') return
    this.phase = 'paused'
    this.engine.pause()
    this.notify()
  }
  resume() {
    if (this.phase !== 'paused' && this.phase !== 'waiting') return
    this.phase = 'running'
    if (this.waiter && this.current) this.current.committed = { receipt: Object.freeze({}) }
    this.waiter?.resolve()
    this.waiter = undefined
    this.engine.resume()
    this.notify()
    this.pump()
  }
  skip() {
    if (this.phase === 'running') this.engine.skip()
  }
  finish(): Promise<void> {
    if (!this.active || this.sealed) return Promise.reject(this.error ?? new CommandError('RunClosed'))
    this.sealed = true
    const result = new Promise<void>((resolve, reject) => {
      this.ending = { resolve, reject }
    })
    this.pump()
    return result
  }
  private complete() {
    this.phase = 'finishing'
    this.notify()
    if (this.done) return
    this.engine.release(this.owner!)
    this.phase = 'completed'
    this.ending?.resolve()
    this.ending = undefined
    this.notify()
  }
  stop() {
    if (!this.done) this.terminate('stopped', new CommandError('RunStopped'))
  }
  private terminate(end: 'failed' | 'stopped', error: Error) {
    if (this.done || this.phase === 'stopping') return
    const owned = this.active
    this.sealed = true
    this.phase = 'stopping'
    this.error = error
    this.notify()
    const outstanding = this.current ? [this.current, ...this.queue] : this.queue
    this.current = undefined
    this.queue = []
    for (const entry of outstanding) {
      const committed = entry.committed ?? this.engine.committed(this.records[entry.index].command)
      if (committed) {
        this.update(entry, { status: 'succeeded', result: committed.result, ...(committed.receipt && {receipt:committed.receipt}), endedMs: this.engine.now })
        entry.resolve(committed.result)
        continue
      }
      this.update(entry, { status: 'cancelled', error: error.name, endedMs: this.engine.now })
      entry.reject(error)
    }
    this.waiter?.reject(error)
    this.waiter = undefined
    this.ending?.reject(error)
    this.ending = undefined
    this.interrupt?.(error)
    if (owned) {
      this.engine.cancel()
      this.engine.release(this.owner!)
    }
    this.phase = end
    this.notify()
  }
}
