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
const ajv = new Ajv({strict:true, allErrors:true})
formats(ajv)
for (const rel of ['definitions/hardware', 'assembly/fixtures', 'kinematics/anchors']) {
  const validate = ajv.compile(read('data/schemas/' + rel.split('/')[1] + '.schema.json'))
  if (!validate(candidate(rel))) throw new Error(ajv.errorsText(validate.errors))
}
const {definitions, legacy} = candidate('definitions/hardware')
for (const d of Object.values(definitions))
  for (const source of d.sources) assert.ok(Object.hasOwn(lock.inputs, source), source)
const {parts, mounts} = candidate('kinematics/anchors')
const {fixtures, byId} = candidate('assembly/fixtures')
const previous = read('src/flex/data/hardware.json')
assert.deepEqual(mounts, previous.mounts)
assert.deepEqual(fixtures, previous.fixtures)
assert.equal(Object.keys(byId).length, 21)
assert.equal(Object.keys(legacy).length, 22)
for (const [name, part] of Object.entries(parts)) assert.ok(definitions[part.id], name)
const api = candidate('compatibility/api/index')
const {commands, aliases, version} = candidate('compatibility/commands/index')
const {methods} = candidate('compatibility/mappings/index')
assert.deepEqual([api.minFlex, api.max, version], ['2.15','2.31',18])
assert.equal(Object.keys(commands).length,112)
assert.equal(Object.keys(aliases).length,113)
for (const name of Object.values(aliases)) assert.ok(Object.hasOwn(commands, name), name)
for (const [name, cl] of Object.entries(api.classes))
  for (const key of Object.keys(cl.members)) assert.ok(methods[name+'.'+key]?.status, name+'.'+key)
for (const [member, command] of Object.entries({
  'ThermocyclerContext.open_lid':'thermocycler/openLid',
  'AbsorbanceReaderContext.open_lid':'absorbanceReader/openLid',
  'HeaterShakerContext.open_labware_latch':'heaterShaker/openLabwareLatch'
})) assert.ok(methods[member]?.commands.includes(command), member)
console.log('Verified baseline, hardware, anchors, slots, API and commands', Object.keys(definitions).length, Object.keys(methods).length)
