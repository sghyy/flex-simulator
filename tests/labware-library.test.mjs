import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import library from '../src/flex/data/labwareLibrary.json' with { type: 'json' }
import spatial from '../src/flex/data/spatial.json' with { type: 'json' }
import hardware from '../src/flex/data/hardware.json' with { type: 'json' }
import { labwareAsset, labwareModel, matchingLabware } from '../src/flex/geometry/labwareLibrary.ts'
import { shapeProfile } from '../src/flex/geometry/shape.ts'

function equivalent(id) {
  const ref = library.models[id]
  const [xDimension, yDimension, zDimension] = ref.size
  return {
    namespace: 'opentrons', version: ref.version,
    parameters: { loadName: id, isTiprack: ref.category === 'tipRack' },
    dimensions: { xDimension, yDimension, zDimension },
    wells: Object.fromEntries(ref.wells.map(([key, x, y, idx]) => {
      const [z, depth, w, h] = ref.sections[idx]
      const section = h == null ? { shape: 'circular', diameter: w } :
        { shape: 'rectangular', xDimension: w, yDimension: h }
      return [key, { x, y, z, depth, ...section }]
    })),
  }
}

test('the visual library resolves all models and preserves saved part identities', () => {
  const keys = new Map(Object.entries(spatial.definitions).map(([part, def]) => [def.model, part]))
  const files = new Set()
  const totals = { models: 0, kits: 0, inserts: 0, wells: 0, prior: 0 }
  for (const [id, ref] of Object.entries(library.models)) {
    const model = labwareModel(id)
    const part = keys.get(id) ?? id
    assert.equal(model.id, id)
    assert.equal(model.version, ref.version)
    assert.equal(labwareModel(part), model)
    const def = equivalent(id)
    const shape = shapeProfile(def)
    assert.equal(matchingLabware(id, def, shape), part, id)
    for (const version of ref.prior) {
      assert.ok(version < ref.version)
      assert.equal(matchingLabware(id, { ...def, version }, shape), part)
    }
    for (const namespace of ['custom', undefined]) {
      assert.equal(matchingLabware(id, { ...def, namespace }, shape), undefined)
    }
    assert.equal(matchingLabware(id, { ...def, version: 99 }, shape), undefined)
    assert.equal(new Set(model.inserts.map(x => x.slot)).size, model.inserts.length)
    const pieces = [model.base, ...model.inserts]
    assert.deepEqual(model.files, [...new Set(pieces.map(p => p.file))])
    for (const p of pieces) {
      assert.equal(labwareAsset(p.file), p.asset)
      assert.ok(p.at.length === 3 && p.at.every(Number.isFinite))
      files.add(p.file)
    }
    totals.models++
    if (model.inserts.length) totals.kits++
    totals.inserts += model.inserts.length
    totals.wells += ref.wells.length
    totals.prior += ref.prior.length
  }
  assert.deepEqual(totals, { models: 136, kits: 42, inserts: 1380, wells: 9747, prior: 39 })
  assert.equal(files.size, 132)
  assert.deepEqual(files, new Set(Object.keys(library.files)))
  for (const key of keys.keys()) assert.ok(labwareModel(key))
  for (const id of ['protocol_engine_lid_stack_object', 'unknown', '__proto__']) {
    assert.equal(labwareModel(id), undefined)
    assert.equal(labwareAsset(id), undefined)
  }
})

test('shipped GLBs match their index and carry the declared floor markers', () => {
  for (const [file, id] of Object.entries(library.files)) {
    const bytes = readFileSync(new URL('../public/models/local/' + file + '.glb', import.meta.url))
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
    assert.equal(bytes.readUInt32LE(8), bytes.length)
    if (!file.startsWith('ware-') && !file.startsWith('piece-')) continue
    const glb = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)))
    assert.equal(glb.nodes[0].name, id)
    if (!file.startsWith('ware-')) continue
    const markers = new Map(glb.nodes.filter(n => n.name.startsWith('well.')).map(n => [n.name, n]))
    const ref = library.models[id]
    assert.equal(markers.size, ref.wells.length)
    for (const [key, x, y, s] of ref.wells) {
      const expected = [x, ref.sections[s][0], -y]
      const { translation } = markers.get('well.' + key)
      assert.ok(expected.every((value, i) => Math.abs(value - translation[i] * 1000) < 1e-5), id + ' ' + key)
    }
  }
})

test('variants reuse the textured carrier and preserve every seat position', () => {
  for (const key of Object.keys(hardware.variants)) {
    const model = labwareModel(key)
    assert.deepEqual(model.files, ['rack', 'tip-' + key])
    assert.deepEqual(model.inserts.map(i => i.at), hardware.seatsMm)
    assert.equal(model.base.asset, 'base-flex-96-tiprack')
  }
  assert.equal(labwareModel('lid').base.file, 'lid')
  assert.equal(labwareModel('adapter').base.file, 'adapter')
})

test('mixed carriers validate each aperture and independent local offsets', () => {
  const id = 'opentrons_10_tuberack_falcon_4x50ml_6x15ml_conical'
  const d = equivalent(id)
  const model = labwareModel(id)
  assert.equal(model.files.length, 3)
  assert.equal(labwareModel('opentrons_10_tuberack_nest_4x50ml_6x15ml_conical').base.file, model.base.file)
  const [other] = Object.values(d.wells).filter(w => w.diameter !== d.wells.A1.diameter)
  other.diameter = d.wells.A1.diameter
  assert.equal(matchingLabware(id, d, shapeProfile(d)), undefined)
  const { base, inserts } = labwareModel('opentrons_96_flat_bottom_adapter_nest_wellplate_200ul_flat')
  assert.ok(base.at.every((v, i) => Math.abs(v - [8.3, 5.2, 0][i]) < 1e-6))
  assert.ok(inserts[0].at.every((v, i) => Math.abs(v - [0, 0, 1.2][i]) < 1e-6))
  assert.equal(inserts[0].file, labwareModel('nest_96_wellplate_200ul_flat').base.file)
})
