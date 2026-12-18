import schema from '../../../data/compatibility/commands/constraints.json' with { type: 'json' }
import { commandCapability, type CommandByName } from '../core/capabilities.ts'
import { CommandError } from '../engine/errors.ts'

// Command Schema 18 has 112 request forms and 113 discriminator values.
// The simulator always requires a discriminator, even if one Python model
// would supply a default. A UI action must not have to construct a Python API.
type Registered = {
  [K in keyof CommandByName]: Readonly<{commandType: K} & CommandByName[K]['request']>
}[keyof CommandByName]
export type DoorRequest = Readonly<{
  commandType: 'simulator/openDoor' | 'simulator/closeDoor'
  key?: string
  params: Record<string, never>
}>
export type DeviceRequest = Registered | DoorRequest
export type Data = Record<string, unknown>
type Rule = {
  $ref?: string
  type?: string
  anyOf?: Rule[]
  enum?: unknown[]
  const?: unknown
  properties?: Record<string, Rule>
  required?: string[]
  propertyNames?: Rule
  additionalProperties?: boolean | Rule
  items?: Rule
  prefixItems?: Rule[]
  minItems?: number
  maxItems?: number
  minimum?: number
  exclusiveMinimum?: number
  pattern?: string
}
const defs: Record<string, Rule> = schema.$defs
const door: Rule = {
  type: 'object', required: ['commandType', 'params'],
  properties: { key: {type:'string'}, commandType: {type:'string'}, params: {type:'object', properties:{}} },
}

export function object(value: unknown): value is Data {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}
export function invalid(path: string): never { throw new CommandError('InvalidCommand', path) }

// Interpret only the keywords used by the pinned, local constraints. No dynamic
// code generation or remote schemas. Extra fields in closed payloads are
// rejected rather than discarded by a visual adapter.
function mismatch(rule: Rule, value: unknown, path: string): string | undefined {
  if (rule.$ref) return mismatch(defs[rule.$ref.slice('#/$defs/'.length)], value, path)
  if (rule.anyOf && !rule.anyOf.some(r => !mismatch(r, value, path))) return path
  if (rule.enum && !rule.enum.includes(value)) return path
  if (Object.hasOwn(rule,'const') && rule.const !== value) return path
  switch (rule.type) {
    case 'object': {
      if (!object(value)) return path
      for (const key of rule.required ?? []) if (!Object.hasOwn(value,key)) return path + '.' + key
      for (const [key, item] of Object.entries(value)) {
        const p = path + '.' + key
        if (rule.propertyNames && mismatch(rule.propertyNames, key, p)) return p
        const sub = rule.properties && Object.hasOwn(rule.properties,key) ? rule.properties[key] : rule.additionalProperties
        if (sub === false || (sub === undefined && rule.properties)) return p
        if (sub && sub !== true) {
          const error = mismatch(sub,item,p)
          if (error) return error
        }
      }
      break
    }
    case 'array':
      if (!Array.isArray(value) || value.length < (rule.minItems ?? 0) || value.length > (rule.maxItems ?? Infinity)) return path
      for (let i=0;i<value.length;i++) {
        const child = rule.prefixItems?.[i] ?? rule.items
        if (child) {
          const error = mismatch(child,value[i],path+'['+i+']')
          if (error) return error
        }
      }
      break
    case 'null': if (value !== null) return path; break
    case 'boolean': if (typeof value !== 'boolean') return path; break
    case 'string':
      if (typeof value !== 'string' || (rule.pattern && !new RegExp(rule.pattern).test(value))) return path
      break
    case 'integer':
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value) ||
          (rule.type === 'integer' && !Number.isInteger(value)) ||
          (rule.minimum !== undefined && value < rule.minimum) ||
          (rule.exclusiveMinimum !== undefined && value <= rule.exclusiveMinimum)) return path
      break
    case undefined: break
    default: throw new Error('Unrecognized schema type ' + rule.type)
  }
}

function freezeData(value: unknown): void {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return
  Object.freeze(value)
  for (const child of Object.values(value)) freezeData(child)
}

// Even a free-form 'custom' payload is JSON, never a live device or executable.
export function checkData(value: unknown, path: string, parents=new Set<object>()): void {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' ||
      (typeof value === 'number' && Number.isFinite(value))) return
  const array = Array.isArray(value)
  if ((!array && !object(value)) || parents.has(value) || parents.size > 96) invalid(path)
  parents.add(value)
  const keys = Reflect.ownKeys(value)
  if (array && keys.length !== value.length + 1) invalid(path)
  for (const k of keys) {
    if (array && k === 'length') continue
    const field = Object.getOwnPropertyDescriptor(value,k)
    if (typeof k !== 'string' || !field?.enumerable || !('value' in field) ||
        (array && (!/^(0|[1-9]\d*)$/.test(k) || Number(k) >= value.length))) invalid(path)
    checkData(field.value,path+'.'+k,parents)
  }
  parents.delete(value)
}

export function parseRequest(raw: unknown): DeviceRequest {
  checkData(raw,'command',new Set())
  if (!object(raw) || typeof raw.commandType !== 'string') invalid('commandType')
  const name = raw.commandType
  const entry = commandCapability(name)
  const rule = name === 'simulator/openDoor' || name === 'simulator/closeDoor' ? door
    : entry?.origin === 'schema' && entry.request ? defs[entry.request] : undefined
  if (!rule) throw new CommandError('UnsupportedCommand', name)
  const error = mismatch(rule,raw,'command')
  if (error) invalid(error)
  if (raw.key === '') invalid('command.key')
  let copy: Data
  try { copy = structuredClone(raw) } catch { return invalid('command') }
  freezeData(copy)
  return copy as DeviceRequest
}
