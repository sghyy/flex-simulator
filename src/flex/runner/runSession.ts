import {RunFrames,type FrameProvider} from '../commands/capture.ts'
import { RunFiles, fileCommands, isFileRequest } from '../commands/runFiles.ts'
import { parseRequest, type DeviceRequest } from '../commands/request.ts'
import { translate, bindings } from '../commands/translate.ts'
import type { Owner } from '../sessions/access.ts'
import { CommandError, type Command, type Engine } from '../engine/engine.ts'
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
  // Replay successful virtual traces against the same instance identities.
  // Timers are local to a run and must be rebound before a recorded wait.
  async replay(records: readonly CommandRecord[]) {
    const source = structuredClone(records).map((r) => ({ ...r, command: { ...r.command } }))
    if (source.some((r) => r.status !== 'succeeded' || r.runId !== source[0].runId))
      throw new CommandError('InvalidReplay')
    const timers = new Map<string, string>()
    const files = new Map<string, string>()
    return this.runDevice(async () => {
      for (const { command, result, request } of source) {
        if (request?.commandType==='captureImage'){
          const frame=parseRequest(request)
          await this.enqueue(translate(frame,this.engine.devices,true),'replay',frame)
          continue
        }
        if (request && isFileRequest(request)) {
          if (request.commandType === 'csvWriteRow') {
            const local = files.get(request.params.fileId)
            if (!local) throw new CommandError('CSVFileNotFoundError')
            request.params.fileId = local
          }
          const created = await this.enqueue(translate(request,this.engine.devices,true),'replay',parseRequest(request))
          if (created && result) files.set(result,created)
          continue
        }
        if (command.taskIds)
          command.taskIds = command.taskIds.map((id) => {
            const next = timers.get(id)
            if (!next) throw new CommandError('UnboundTimer')
            return next
          })
        const value = await this.execute(command, 'replay')
        if (value && result && this.engine.clock.task(value)?.runId === this.id) timers.set(result, value)
      }
    })
  }
  async submit(input: DeviceRequest, sourceId?: string) {
    const request = parseRequest(input)
    const command = translate(request,this.engine.devices,true)
    return this.enqueue(command,sourceId === undefined ? 'protocol' : 'analysis',request,sourceId)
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
    this.records.push(
      Object.freeze({
        id: this.id + '-' + (index + 1),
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
      work=this.frames.capture(request,id,()=>this.current===entry).then(receipt=>{
        entry.committed={result:id,receipt}
        return id
      })
    } else if (request && isFileRequest(request)) {
      try {
        const receipt=this.files.execute(request)
        const result='fileId' in receipt ? String(receipt.fileId) : undefined
        entry.committed={result,receipt}
        work=Promise.resolve(result)
      } catch (error) { work=Promise.reject(error) }
    } else if (bindings.some(type => type === command.commandType)) {
      const device = command.id && this.engine.devices.byId(command.id)
      if (!device || device.definition?.kind !== (command.commandType === 'loadModule' ? 'module' : 'pipette')) {
        work=Promise.reject(new CommandError('StaleBinding'))
      } else {
        const slot=request?.commandType==='loadModule' ? request.params.location.slotName : device.mount
        this.register(device,slot)
        const receipt=command.commandType==='loadModule'
          ? {moduleId:device.id,model:device.model} : {pipetteId:device.id}
        entry.committed={result:device.id,receipt:Object.freeze(receipt)}
        work=Promise.resolve(device.id)
      }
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
