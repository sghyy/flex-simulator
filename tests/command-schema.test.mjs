import test from 'node:test'
import assert from 'node:assert/strict'
import Ajv2020 from 'ajv/dist/2020.js'
import schema from '../data/compatibility/commands/constraints.json' with { type: 'json' }
import index from '../data/compatibility/commands/index.json' with { type: 'json' }
import { parseRequest } from '../src/flex/commands/request.ts'

// Only exercise the data boundary. Nothing here is submitted to a session.
const forms = Object.entries(index.aliases).map(([name, canonical]) => ({
  name, request: index.commands[canonical].request,
}))
const defs = schema.$defs
const ajv = new Ajv2020({ strict: true, ownProperties: true })
ajv.addSchema(schema, 'urn:flex:commands:18')
const validator = request => ajv.getSchema('urn:flex:commands:18#/$defs/' + request)

test('all Schema 18 forms and discriminators are indexed, including pause', () => {
  assert.equal(index.version, 18)
  assert.equal(forms.length, 113)
  const requests = new Set(forms.map(f => f.request))
  assert.equal(requests.size, 112)
  assert.deepEqual(requests, new Set(Object.keys(defs).filter(k => k.endsWith('Create'))))
  const bySchema = {}
  for (const request of requests) {
    const field = defs[request].properties.commandType
    for (const name of field.enum ?? [field.const]) {
      assert.ok(!Object.hasOwn(bySchema, name))
      bySchema[name] = field.default
    }
  }
  assert.deepEqual(index.aliases, bySchema)
  assert.deepEqual(Object.entries(index.aliases).filter(([a, b]) => a !== b), [['pause', 'waitForResume']])
})

test('a future rule outside the runtime validator vocabulary requires explicit review', () => {
  const keywords = new Set([
    '$ref', 'type', 'const', 'enum', 'default', 'properties', 'additionalProperties',
    'propertyNames', 'required', 'anyOf', 'items', 'prefixItems', 'minItems', 'maxItems',
    'minimum', 'exclusiveMinimum', 'pattern',
  ])
  function inspect(rule, path) {
    for (const key of Object.keys(rule)) assert.ok(keywords.has(key), path + ': ' + key)
    if (rule.$ref) {
      assert.deepEqual(Object.keys(rule).filter(k => k !== 'default'), ['$ref'],
        'reference siblings that affect validation need separate handling')
      assert.match(rule.$ref, /^#\/\$defs\/[^/]+$/)
      assert.ok(Object.hasOwn(defs, rule.$ref.slice(8)), path)
    }
    for (const [name, child] of Object.entries(rule.properties ?? {})) inspect(child, path + '.' + name)
    for (const key of ['items', 'propertyNames', 'additionalProperties']) {
      if (typeof rule[key] === 'object') inspect(rule[key], path + '.' + key)
    }
    for (const key of ['anyOf', 'prefixItems']) {
      rule[key]?.forEach((child, i) => inspect(child, path + '.' + key + '[' + i + ']'))
    }
  }
  assert.deepEqual(Object.keys(schema), ['$defs'])
  for (const [name, rule] of Object.entries(defs)) inspect(rule, name)
})

// Synthetic structural witnesses: required fields only, or a single child for
// each optional branch. Empty strings are intentional. These aren't workflows.
function witness(rule, full = false) {
  if (rule.$ref) return witness(defs[rule.$ref.slice(8)], full)
  if (Object.hasOwn(rule, 'const')) return rule.const
  if (rule.enum) return rule.enum[0]
  if (rule.anyOf) return witness(rule.anyOf[0], full)
  switch (rule.type) {
    case 'null': return null
    case 'boolean': return false
    case 'string': return rule.pattern ? 'A1' : ''
    case 'integer':
    case 'number': return rule.minimum ?? (rule.exclusiveMinimum === undefined ? 0 : rule.exclusiveMinimum + 1)
    case 'array':
      if (rule.prefixItems) return rule.prefixItems.map(item => witness(item, full))
      return full ? [witness(rule.items, full)] : []
    case 'object': {
      if (!rule.properties) {
        const key = rule.propertyNames ? witness(rule.propertyNames) : 'field'
        return full ? { [key]: witness(rule.additionalProperties, full) } : {}
      }
      const fields = full ? Object.keys(rule.properties) : rule.required ?? []
      return Object.fromEntries(fields.map(k => [k, witness(rule.properties[k], full)]))
    }
    default: assert.fail('missing synthetic data type ' + rule.type)
  }
}

function checkCopy(input, output) {
  if (input === null || typeof input !== 'object') return
  assert.notEqual(input, output)
  assert.ok(!Object.isFrozen(input))
  assert.ok(Object.isFrozen(output))
  for (const key of Object.keys(input)) checkCopy(input[key], output[key])
}

test('minimal and populated synthetic objects for all 113 names agree with Ajv and are isolated', () => {
  for (const {name, request} of forms) {
    const valid = validator(request)
    for (const full of [false, true]) {
      const input = witness(defs[request], full)
      input.commandType = name
      if (full) input.key = 'sample'
      const snapshot = structuredClone(input)
      assert.ok(valid(input), name + ': ' + ajv.errorsText(valid.errors))
      const parsed = parseRequest(input)
      assert.deepEqual(input, snapshot)
      assert.deepEqual(parsed, snapshot)
      checkCopy(input, parsed)
    }
  }
})

const invalid = { name: 'InvalidCommand' }
test('missing fields, malformed children, bounds and alternatives are checked against Ajv 2020', t => {
  const seen = new Set()
  let comparisons = 0
  let closedObjects = 0
  for (const {name, request} of forms) {
    const valid = validator(request)
    const input = { ...witness(defs[request], true), commandType: name, key: 'sample' }
    const check = expected => {
      comparisons++
      assert.equal(valid(input), expected, name + ': ' + ajv.errorsText(valid.errors))
      if (expected) assert.deepEqual(parseRequest(input), input)
      else assert.throws(() => parseRequest(input),
        input.commandType === '@invalid' ? {name:'UnsupportedCommand'} : invalid, name)
    }
    // Mutate one field at a time, including required fields below arrays and
    // alternate nested types. Keep the rest of the request valid.
    function walk(rule, parent, key) {
      const before = parent[key]
      if (rule.$ref) {
        const ref = rule.$ref.slice(8)
        seen.add(ref)
        return walk(defs[ref], parent, key)
      }
      if (rule.anyOf) {
        for (const alt of rule.anyOf) {
          parent[key] = witness(alt, true)
          check(true)
          walk(alt, parent, key)
        }
        parent[key] = before
        return
      }
      if (rule.type === 'object') {
        for (const field of rule.required ?? []) {
          const original = before[field]
          delete before[field]
          // Some alternatives accept a missing field from another branch.
          if (!valid(input)) check(false)
          else assert.throws(() => parseRequest(input), invalid, name + '.' + field)
          before[field] = original
        }
        if (rule.properties && rule.additionalProperties !== true) {
          before.unexpected = 'extra'
          assert.throws(() => parseRequest(input), invalid, name + ' closed object')
          closedObjects++
          delete before.unexpected
        }
        if (rule.propertyNames) {
          seen.add(rule.propertyNames.$ref.slice(8))
          before.unknownAxis = 0
          check(false)
          delete before.unknownAxis
        }
        for (const field of Object.keys(before)) {
          const child = rule.properties?.[field] ?? rule.additionalProperties
          if (child && child !== true) walk(child, before, field)
        }
      }
      if (rule.type === 'array') {
        before.forEach((_, i) => walk(rule.prefixItems?.[i] ?? rule.items, before, i))
        if (rule.minItems) { parent[key] = []; check(false) }
        if (rule.maxItems) { parent[key] = [...before, before[0]]; check(false) }
      }
      if (rule.minimum !== undefined || rule.exclusiveMinimum !== undefined) {
        parent[key] = rule.exclusiveMinimum ?? rule.minimum - 1
        check(false)
      }
      if (rule.enum || rule.pattern || Object.hasOwn(rule, 'const')) {
        parent[key] = '@invalid'
        if (!valid(input)) check(false)
      }
      if (rule.type === 'integer') {
        parent[key] = 1.25
        if (!valid(input)) check(false)
      }
      parent[key] = rule.type === 'array' ? 0 : []
      if (!valid(input)) check(false)
      parent[key] = before
    }
    walk({$ref: '#/$defs/' + request}, {input}, 'input')
  }
  assert.deepEqual(seen, new Set(Object.keys(defs)))
  t.diagnostic(seen.size + ' definitions, ' + comparisons + ' checks vs Ajv, ' +
    closedObjects + ' closed objects with an extra field')
})

test('simulator envelopes distinguish explicit types, unsupported names and invalid keys', () => {
  for (const { name, request } of forms) {
    const minimal = witness(defs[request])
    assert.throws(() => parseRequest(minimal), invalid)
    assert.throws(() => parseRequest({...minimal, commandType: name, key: ''}), invalid)
    assert.throws(() => parseRequest({...minimal, commandType: name, params: 0}), invalid)
  }
  for (const commandType of ['not-registered', 'constructor', '__proto__', ...Object.keys(index.sourceOnly)]) {
    assert.throws(() => parseRequest({commandType, params: {}}), {name:'UnsupportedCommand'})
  }
  for (const commandType of ['simulator/openDoor', 'simulator/closeDoor']) {
    const request = {commandType, params: {}}
    assert.deepEqual(parseRequest(request), request)
    assert.throws(() => parseRequest({...request, params: {unexpected: true}}), invalid)
  }
})

test('open JSON maps accept arbitrary JSON, never mutable non-JSON objects', () => {
  const input = {commandType:'custom', params:{note:{entries:[null, true, 4, 'text']}}}
  assert.ok(validator(index.commands.custom.request)(input))
  const output = parseRequest(input)
  checkCopy(input, output)
  input.params.note.entries.pop()
  assert.equal(output.params.note.entries.length, 4)
  const cyclic = {}
  cyclic.self = cyclic
  const accessor = {get x() { assert.fail('must not invoke accessors') }}
  for (const bad of [new Map(), new Date(), new Set(), NaN, Infinity, 1n, undefined, cyclic,
    Array(1), () => null, Symbol('x'), accessor, {[Symbol('hidden')]: 1},
    Object.defineProperty({}, 'hidden', {value: true}), Object.assign([], {key: 'extra'})]) {
    assert.throws(() => parseRequest({commandType:'custom', params:{bad}}), invalid)
  }
})
