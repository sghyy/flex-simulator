// Supplement the rendered anchor catalogue with display metadata only.
// node scripts/derive-objects.mjs --check <locked-opentrons-directory>
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import spatial from '../src/flex/data/spatial.json' with { type: 'json' }
import lock from '../data/upstream.lock.json' with { type: 'json' }

const [mode, source] = process.argv.slice(2)
assert.ok(mode === '--write' || mode === '--check')
const root = source ?? (process.env.FLEX_UPSTREAM_CACHE && resolve(process.env.FLEX_UPSTREAM_CACHE, lock.version))
assert.ok(root, 'Supply the locked source directory or set FLEX_UPSTREAM_CACHE')
assert.equal(spatial.sourceCommit, lock.commit)
const output = new URL('../src/flex/data/objects.json', import.meta.url)
function read(path) {
  const bytes = readFileSync(resolve(root, path))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), lock.inputs[path][2], path)
  return JSON.parse(bytes)
}

// Order and fields follow protocol_engine/state/addressable_areas.py.
const { addressableAreas, cutouts, calibrationPoints } = read('shared-data/deck/definitions/5/ot3_standard.json').locations
const slots = ['slot', 'stagingSlot'].flatMap(type =>
  addressableAreas.filter(a => a.areaType === type)
    .sort((a, b) => b.id[0].localeCompare(a.id[0]) || Number(a.id[1]) - Number(b.id[1]))
    .map(({ id, offsetFromCutoutFixture, boundingBox, displayName, features, compatibleModuleTypes = [] }) => {
      const parent = type === 'slot' ? id : id[0] + '3'
      const origin = cutouts.find(c => c.id === 'cutout' + parent).position
      const position = origin.map((n, i) => n + offsetFromCutoutFixture[i])
      return { id, position, boundingBox, displayName, compatibleModuleTypes, features, orientation: null }
    }),
)
assert.equal(slots.length, 16)
const records = []
for (const [key, { model, version, wells }] of Object.entries(spatial.definitions)) {
  const raw = read('shared-data/labware/definitions/2/' + model + '/' + version + '.json')
  assert.equal(raw.parameters.loadName, model)
  assert.equal(raw.version, version)
  assert.deepEqual(raw.ordering.flat(), wells.map(([name]) => name))
  // Most definitions share one shape. Mixed grids preserve exact per-well data in anchor order.
  const shapes = []
  const shapeByWell = wells.map(([name]) => {
    const { shape, diameter, xDimension, yDimension, totalLiquidVolume } = raw.wells[name]
    const value = { shape, diameter, xDimension, yDimension, totalLiquidVolume }
    const index = shapes.findIndex(s => JSON.stringify(s) === JSON.stringify(value))
    return index < 0 ? shapes.push(value) - 1 : index
  })
  const record = {
    namespace: raw.namespace,
    displayName: raw.metadata.displayName,
    lid: raw.allowedRoles?.includes('lid') ?? false,
    adapter: raw.allowedRoles?.includes('adapter') ?? false,
    parameters: raw.parameters,
    stackingOffsetZ: raw.stackingOffsetWithLabware?.[model]?.z ?? raw.stackingOffsetWithLabware?.default?.z,
    shapes,
    shapeByWell: shapes.length > 1 ? shapeByWell : undefined,
  }
  records.push('    ' + JSON.stringify(key) + ': ' + JSON.stringify(record))
}
const result = [
  '{',
  '  "sourceCommit": ' + JSON.stringify(lock.commit) + ',',
  '  "calibration": ' + JSON.stringify(calibrationPoints) + ',',
  '  "slots": [',
  slots.map(slot => '    ' + JSON.stringify(slot)).join(',\n'),
  '  ],',
  '  "definitions": {',
  records.join(',\n'),
  '  }',
  '}',
  '',
].join('\n')
if (mode === '--write') writeFileSync(output, result)
else assert.ok(readFileSync(output, 'utf8').replaceAll('\r\n', '\n') === result, 'Metadata changed')
console.log(records.length + ' virtual objects and ' + slots.length + ' deck addresses for ' + lock.version)
