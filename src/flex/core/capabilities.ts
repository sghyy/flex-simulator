import { aliases, classFloors, commands, members, minimum, maximum, parents } from './catalog.generated.ts'
import type { ApiContracts } from './interfaces.generated.ts'
export type { ApiContracts, CommandContracts, CommandByName } from './interfaces.generated.ts'

// These are *target* interfaces. A runtime object must not be cast to its entire
// upstream interface. Supported calls retain the current simulator's arguments.
export type MemberName = keyof typeof members
export type CommandName = keyof typeof commands | keyof typeof aliases
export type Execution =
  | 'motion' | 'control' | 'manual' | 'background' | 'state'
  | 'query' | 'composite' | 'binding' | 'wait'
export type StateOwner =
  | 'hardware' | 'spatial' | 'protocol' | 'motion' | 'command' | 'session' | 'task'
type Status = 'subset' | 'unimplemented' | 'not-applicable' | 'internal'
type Kind = 'method' | 'property' | 'setter'
type Mapping = 'review' | 'direct' | 'query'
type Origin = 'schema' | 'source-only' | 'local'

// Compact generated rows keep the full Python signatures and JSON schemas out of
// the Web runtime. Only this file decodes the rows into named, immutable views.
export type MemberRow = readonly [
  Kind, Status, StateOwner, Execution, string, string | null, Mapping,
  readonly string[], readonly string[], readonly string[],
]
export type CommandRow = readonly [
  Status, StateOwner, Execution, Origin, string | null, string | null,
]
const methodTable: Readonly<Record<string, MemberRow>> = members
const commandTable: Readonly<Record<string, CommandRow>> = commands
const aliasTable: Readonly<Record<string, string>> = aliases

export const memberNames = Object.freeze(Object.keys(members) as MemberName[])
export const commandNames = Object.freeze([...Object.keys(commands), ...Object.keys(aliases)] as CommandName[])

function version(level: string) {
  return typeof level === 'string' && /^2\.(0|[1-9]\d?)$/.test(level) ? Number(level.slice(2)) : -1
}

/** A setter is addressed explicitly as Class.property.setter. Candidate command
 * edges describe static analysis and must never be executed as a sequence. */
export function memberCapability(name: string, level: string = maximum) {
  const dot = name.indexOf('.')
  if (dot < 1) return undefined
  const klass = name.slice(0, dot)
  const declared = !Object.hasOwn(methodTable, name) && Object.hasOwn(parents, klass)
    ? parents[klass] + name.slice(dot)
    : name
  if (!Object.hasOwn(methodTable, declared)) return undefined
  const [kind, support, owner, execution, source, requires, mapping, candidates, notes, checks] = methodTable[declared]
  const classLevel = Object.hasOwn(classFloors, klass) ? classFloors[klass] : minimum
  const floor = Math.max(version(minimum), version(classLevel), version(requires ?? minimum))
  const status = klass === 'MagneticModuleContext' ? 'not-applicable'
    : version(level) < floor || version(level) > version(maximum) ? 'outside-version'
    : support
  return Object.freeze({
    name, declared, kind, status, level, minimum: '2.' + floor, requires, owner, execution, source, mapping,
    candidateCommands: Object.freeze([...candidates]),
    versionNotes: Object.freeze([...notes]),
    versionChecks: Object.freeze([...checks]),
  })
}

/** Source-only, simulator-specific and schema commands remain distinguishable.
 * Alias normalization is for lookup and does not bypass session permissions. */
export function commandCapability(name: string) {
  const canonical = Object.hasOwn(aliasTable, name) ? aliasTable[name] : name
  if (!Object.hasOwn(commandTable, canonical)) return undefined
  const [status, owner, execution, origin, source, request] = commandTable[canonical]
  return Object.freeze({ name, canonical, status, owner, execution, origin, source, request })
}

export class UnsupportedCapabilityError extends Error {
  readonly code = 'UnsupportedCapability'
  readonly capability: string
  readonly reason: Status | 'outside-version' | 'unknown' | 'unbound' | 'read-only'
  constructor(capability: string, reason: UnsupportedCapabilityError['reason']) {
    super('Unsupported capability ' + capability + ' (' + reason + ')')
    this.name = 'UnsupportedCapabilityError'
    this.capability = capability
    this.reason = reason
  }
}

export function requireMember(name: string, level?: string) {
  const entry = memberCapability(name, level)
  if (entry?.status !== 'subset') throw new UnsupportedCapabilityError(name, entry?.status ?? 'unknown')
  return entry
}
export function requireCommand(name: string) {
  const entry = commandCapability(name)
  if (entry?.status !== 'subset') throw new UnsupportedCapabilityError(name, entry?.status ?? 'unknown')
  return entry
}

/** Opt-in guard at a public object boundary. Keep originals in the instance
 * registry and bind to the original receiver (private fields and scoped run
 * proxies require it). Never extend prototypes or synthesize success. */
export function guardedApi<T extends object>(klass: keyof ApiContracts, target: T, level?: string): T {
  return new Proxy(target, {
    get(object, key) {
      const name = typeof key === 'string' ? klass + '.' + key : ''
      const info = memberCapability(name, level)
      if (!info) return Reflect.get(object, key, object)
      requireMember(name, level)
      if (!Reflect.has(object, key)) throw new UnsupportedCapabilityError(name, 'unbound')
      const value = Reflect.get(object, key, object)
      if (info.kind !== 'method') return value
      if (typeof value !== 'function') throw new UnsupportedCapabilityError(name, 'unbound')
      return value.bind(object)
    },
    set(object, key, value) {
      const name = typeof key === 'string' ? klass + '.' + key : ''
      if (memberCapability(name, level)) {
        if (!memberCapability(name + '.setter', level)) throw new UnsupportedCapabilityError(name, 'read-only')
        requireMember(name + '.setter', level)
      }
      return Reflect.set(object, key, value, object)
    },
  })
}
