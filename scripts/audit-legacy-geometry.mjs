// Optional, local source audit. Building the app uses the checked-in registration only.
// Pass a checkout of the pinned lab-twin-studio source, or its device-data snapshot.
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import current from '../data/definitions/hardware.json' with { type: 'json' }
import spatial from '../src/flex/data/spatial.json' with { type: 'json' }
import { isDeepStrictEqual } from 'node:util'

const source = '8b5ae874f5c72e0be2207954cb5175b6154c7fa9'
if (!process.argv[2]) throw new Error('Pass the old project directory')
const base = resolve(process.argv[2], 'device-data/definitions')
const records = {}
const files = []
for (const folder of readdirSync(base, { withFileTypes: true })
  .filter((x) => x.isDirectory())
  .sort((a, b) => (a.name < b.name ? -1 : 1))) {
  for (const file of readdirSync(resolve(base, folder.name))
    .filter((n) => n.endsWith('.json'))
    .sort()) {
    const data = readFileSync(resolve(base, folder.name, file))
    const d = JSON.parse(data)
    assert.ok(!Object.hasOwn(records, d.id))
    records[d.id] = d
    files.push({
      path: folder.name + '/' + file,
      id: d.id,
      blob: createHash('sha1')
        .update('blob ' + data.length + '\0')
        .update(data)
        .digest('hex'),
    })
  }
}
const digest = createHash('sha256').update(JSON.stringify(files)).digest('hex')
// Path and blob identities checked against the pinned Git tree (LF checkout).
assert.equal(
  digest,
  '031c805836b8e1a04ccc1aef8309353a55b36560322eb8401549e6d5004f694a',
  'Expected the 66 pinned legacy definition blobs',
)
const report = {
  source,
  digest,
  files: files.length,
  hardware: [],
  ware: [],
  pairs: [],
  tipFit: { source, units: 'mm', pipettes: {}, tips: {} },
}
const lookup = (d) =>
  Object.entries(spatial.definitions).find(
    ([, x]) => x.model === d.loadName && x.version === d.upstreamVersion,
  )?.[0]
for (const d of Object.values(records)) {
  if (d.category === 'tip') continue
  if (d.kind === 'labware') {
    const local = lookup(d)
    assert.ok(local, 'Missing ware ' + d.id)
    const ware = spatial.definitions[local]
    report.ware.push({
      id: d.id,
      part: local,
      model: ware.model,
      version: ware.version,
      wells: ware.wells.length,
      grip: ware.grip?.source ?? 'bounds-or-unavailable',
    })
    if (d.tipDefinitionId) {
      const shape = records[d.tipDefinitionId]
      assert.deepEqual(shape.mouthMm, [0, 0, 0])
      assert.deepEqual(shape.outletMm, [0, 0, -d.tipGeometry.lengthMm])
      report.tipFit.tips[local] = { id: shape.id, lengthMm: d.tipGeometry.lengthMm }
    }
    continue
  }
  const key = d.id === 'flex.deck.standard' ? 'flex.deck' : d.id
  const registered = current.definitions[key]
  assert.ok(registered, 'Missing hardware ' + d.id)
  const audit = { id: d.id, registered: key, fieldsEqual: [], fieldsChanged: [], fieldsMigratedOrOmitted: [] }
  for (const [field, value] of Object.entries(d)) {
    if (!Object.hasOwn(registered, field)) audit.fieldsMigratedOrOmitted.push(field)
    else (isDeepStrictEqual(value, registered[field]) ? audit.fieldsEqual : audit.fieldsChanged).push(field)
  }
  report.hardware.push(audit)
  if (d.kind !== 'pipette') continue
  assert.equal(d.officialHardwareRevision, registered.hardwareRevision)
  assert.deepEqual(d.nozzlePositionsMm, registered.nozzlePositionsMm)
  assert.deepEqual(d.nozzleLayouts, registered.nozzleLayouts)
  const fit = { visualTipOverlapMm: d.visualTipOverlapMm, ejectorRestHeightMm: d.ejectorRestHeightMm }
  if (d.fullTipRackAdapterId) {
    fit.adapter = lookup(records[d.fullTipRackAdapterId])
    assert.equal(d.fullTipRackConnectDistanceMm, registered.fullTipRackConnectDistanceMm)
  }
  report.tipFit.pipettes[d.id] = fit
  const uris = d.compatibleTipRackIds.map((id) => {
    const rack = records[id]
    assert.equal(d.visualTipOverlapMm, rack.tipGeometry.referenceOverlapMm)
    report.pairs.push({
      instrument: d.id,
      channels: d.channels,
      rack: lookup(rack),
      tip: rack.tipDefinitionId,
    })
    return rack.namespace + '/' + rack.loadName + '/' + rack.upstreamVersion
  })
  assert.deepEqual(uris.sort(), [...registered.compatibleTipRackUris].sort())
}
assert.equal(report.hardware.length, 22)
assert.equal(report.ware.length, 36)
assert.equal(Object.keys(report.tipFit.tips).length, 8)
assert.equal(report.pairs.length, 32)
if (process.argv.includes('--check')) {
  const copy = JSON.parse(readFileSync(new URL('../data/visual/tip-fit.json', import.meta.url)))
  assert.deepEqual(copy, report.tipFit)
}
console.log(JSON.stringify(report, null, 2))
