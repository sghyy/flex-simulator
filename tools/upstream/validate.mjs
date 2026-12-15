import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import Ajv from 'ajv/dist/2020.js'
import formats from 'ajv-formats'

const target = resolve(process.argv[2] ?? 'data')
const read = (name) => JSON.parse(readFileSync(name, 'utf8'))
const candidate = (name) => read(resolve(target, name + '.json'))
const baseline = read('src/flex/baseline.json')
const lock = candidate('upstream.lock')
assert.equal(lock.commit, baseline.sourceCommit)
assert.equal(lock.version, baseline.robotSoftwareVersion)
assert.equal(lock.pinned, true)
assert.equal(lock.contract, 2)
for (const [layer, blob, sha] of Object.values(lock.inputs)) {
  assert.ok(lock.layers[layer])
  assert.match(blob, /^[a-f0-9]{40}$/)
  assert.match(sha, /^[a-f0-9]{64}$/)
}
const ajv = new Ajv({ strict: true, allErrors: true })
formats(ajv)
for (const rel of ['definitions/hardware', 'assembly/fixtures', 'kinematics/anchors']) {
  const validate = ajv.compile(read('data/schemas/' + rel.split('/')[1] + '.schema.json'))
  if (!validate(candidate(rel))) throw new Error(ajv.errorsText(validate.errors))
}
const { definitions, legacy } = candidate('definitions/hardware')
for (const d of Object.values(definitions))
  for (const source of d.sources) assert.ok(Object.hasOwn(lock.inputs, source), source)
const { parts, mounts } = candidate('kinematics/anchors')
const { fixtures, byId } = candidate('assembly/fixtures')
const previous = read('src/flex/data/hardware.json')
assert.deepEqual(mounts, previous.mounts)
assert.deepEqual(fixtures, previous.fixtures)
assert.equal(Object.keys(byId).length, 21)
assert.equal(Object.keys(legacy).length, 22)
for (const [name, part] of Object.entries(parts)) assert.ok(definitions[part.id], name)
const api = candidate('compatibility/api/index')
const { commands, aliases, version } = candidate('compatibility/commands/index')
const { methods } = candidate('compatibility/mappings/index')
const { $defs } = candidate('compatibility/commands/constraints')
for (const [name, info] of Object.entries(commands)) {
  assert.ok(Object.hasOwn($defs, info.request), name)
  const type = $defs[info.request].properties.commandType
  for (const alias of type.enum ?? [type.const]) assert.equal(aliases[alias], name, alias)
  for (const path of [info.source, info.execute, ...info.stateReferences]) {
    assert.ok(Object.hasOwn(lock.inputs, path.split('#')[0]), path)
  }
  assert.ok(['indexed', 'internal', 'excluded'].includes(info.status), name)
}
function checkReferences(node) {
  if (!node || typeof node !== 'object') return
  if (node.$ref) {
    assert.ok(node.$ref.startsWith('#/$defs/'), node.$ref)
    assert.ok(Object.hasOwn($defs, node.$ref.slice(8)), node.$ref)
  }
  for (const child of Object.values(node)) checkReferences(child)
}
checkReferences($defs)
assert.deepEqual([api.minFlex, api.max, version], ['2.15', '2.31', 18])
assert.equal(Object.keys(commands).length, 112)
assert.equal(Object.keys(aliases).length, 113)
for (const name of Object.values(aliases)) assert.ok(Object.hasOwn(commands, name), name)
const members = new Set()
for (const [name, cl] of Object.entries(api.classes)) {
  for (const [key, signature] of Object.entries(cl.members)) {
    const member = name + '.' + key
    members.add(member)
    assert.ok(Object.hasOwn(lock.inputs, signature.source.split('#')[0]), signature.source)
    assert.ok(['direct', 'query', 'review'].includes(methods[member]?.status), member)
    for (const command of methods[member].commands) assert.ok(Object.hasOwn(aliases, command), command)
  }
}
assert.deepEqual(new Set(Object.keys(methods)), members)
for (const [member, command] of Object.entries({
  'ThermocyclerContext.open_lid': 'thermocycler/openLid',
  'AbsorbanceReaderContext.open_lid': 'absorbanceReader/openLid',
  'HeaterShakerContext.open_labware_latch': 'heaterShaker/openLabwareLatch',
}))
  assert.ok(methods[member]?.commands.includes(command), member)
console.log(
  'Verified baseline, hardware, anchors, slots, API and commands',
  Object.keys(definitions).length,
  Object.keys(methods).length,
)
