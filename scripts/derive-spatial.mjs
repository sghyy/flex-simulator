// Extract display geometry only. Source material is not part of the Web bundle.
// node scripts/derive-spatial.mjs --check <path-to-locked-opentrons-source>
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import hardware from '../src/flex/data/hardware.json' with { type: 'json' }
import wares from '../src/flex/data/wares.json' with { type: 'json' }
import lock from '../data/upstream.lock.json' with { type: 'json' }

const [action, source] = process.argv.slice(2)
assert.ok(action === '--check' || action === '--write', 'Expected --check or --write')
const root =
  source ?? (process.env.FLEX_UPSTREAM_CACHE && resolve(process.env.FLEX_UPSTREAM_CACHE, lock.version))
assert.ok(root, 'Pass the locked source directory or set FLEX_UPSTREAM_CACHE')
const output = fileURLToPath(new URL('../src/flex/data/spatial.json', import.meta.url))
const records = []
let count = 0
let sharedRack

function meshHeight(name) {
  const glb = readFileSync(new URL('../public/models/local/' + name + '.glb', import.meta.url))
  const { nodes, meshes, accessors } = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)))
  assert.ok(
    nodes.every((n) => !n.translation && !n.matrix && !n.rotation && !n.scale),
    name,
  )
  const top = Math.max(
    ...meshes.flatMap((m) => m.primitives.map((p) => accessors[p.attributes.POSITION].max[1])),
  )
  return Math.round(top * 1e6) / 1000
}

// Use a model's three contact markers only if their hierarchy and dimensions
// agree with the locked source. Unmarked geometry is explicitly distinguished.
function gripFor(key, size, height) {
  if (height === undefined) return undefined
  assert.ok(Number.isFinite(height))
  const result = { centerMm: [size[0] / 2, size[1] / 2, height], widthMm: size[1], source: 'definition' }
  const ware = wares.find((w) => w.key === key)
  if (!ware) return result
  const glb = readFileSync(new URL('../public/models/local/' + ware.model + '.glb', import.meta.url))
  const { nodes } = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)))
  const markers = ['CENTER', 'NEG_Y_FACE', 'POS_Y_FACE'].map((tag) =>
    nodes.find((n) => n.name === 'GRIP_' + tag + '_ANCHOR'),
  )
  if (!markers.some(Boolean)) return result
  for (const [i, marker] of markers.entries()) {
    const [x, z, negativeY] = marker.translation
    const y = [result.centerMm[1], 0, size[1]][i]
    const expected = [result.centerMm[0], y, height]
    assert.ok(
      [x, -negativeY, z].every((v, k) => Math.abs(v * 1000 - expected[k]) < 0.00001),
      key,
    )
    for (let n = marker; n; n = nodes.find((p) => p.children?.includes(nodes.indexOf(n)))) {
      assert.ok(!n.matrix && !n.rotation && !n.scale && (n === marker || !n.translation), key)
    }
  }
  return { ...result, source: 'model' }
}

function add(key, model, pinned) {
  const folder = 'shared-data/labware/definitions/2/' + model + '/'
  const versions = Object.keys(lock.inputs)
    .filter((k) => k.startsWith(folder) && /^\d+\.json$/.test(k.slice(folder.length)))
    .map((k) => parseInt(k.slice(folder.length), 10))
  const version = pinned ?? Math.max(...versions)
  const path = folder + version + '.json'
  assert.ok(lock.inputs[path], 'Unregistered geometry ' + path)
  const bytes = readFileSync(resolve(root, path))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), lock.inputs[path][2], path)
  const json = JSON.parse(bytes)
  assert.equal(json.version, version, model)
  assert.equal(json.parameters.loadName, model)
  const size = ['xDimension', 'yDimension', 'zDimension'].map((k) => json.dimensions[k])
  assert.ok(size.every(Number.isFinite), model)
  const order = json.ordering.flat()
  assert.deepEqual(order.slice().sort(), Object.keys(json.wells).sort(), model)
  const wells = order.map((name, i) => {
    const { x, y, z, depth } = json.wells[name]
    assert.ok([x, y, z, depth].every(Number.isFinite), model + ' ' + name)
    if (pinned) assert.deepEqual([x, y, z + depth], hardware.seatsMm[i], model + ' ' + name)
    return [name, x, y, z, depth]
  })
  if (pinned) assert.equal(wells.length, hardware.seatsMm.length)
  count += wells.length
  const grip = gripFor(key, size, json.gripHeightFromLabwareBottom)
  if (pinned) {
    const rack = { footprint: size.slice(0, 2), grip, order }
    sharedRack ??= rack
    assert.deepEqual(rack, sharedRack)
  }
  records.push('    ' + JSON.stringify(key) + ': ' + JSON.stringify({ model, version, size, grip, wells }))
}

for (const { key } of wares) add(key, key)
add('lid', 'opentrons_flex_tiprack_lid')
add('adapter', 'opentrons_flex_96_tiprack_adapter')
for (const [key, id] of Object.entries(hardware.variants)) {
  const [, model, v] = id.split('.')
  add(key, model, Number(v.slice(1)))
}
const body = [
  '{',
  '  "sourceCommit": ' + JSON.stringify(lock.commit) + ',',
  '  "sharedRack": ' +
    JSON.stringify({
      ...sharedRack,
      rack: meshHeight('rack'),
      covered: hardware.lidMm[2] + meshHeight('lid'),
    }) +
    ',',
  '  "columns": ["name", "xMm", "yMm", "zMm", "depthMm"],',
  '  "definitions": {',
  records.join(',\n'),
  '  }',
  '}',
  '',
].join('\n')
if (action === '--write') writeFileSync(output, body)
else assert.ok(readFileSync(output, 'utf8').replaceAll('\r\n', '\n') === body, 'Spatial geometry changed')
console.log(records.length + ' definitions, ' + count + ' visual anchors from ' + lock.version)
