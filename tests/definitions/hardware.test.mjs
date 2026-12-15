import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import Ajv from 'ajv/dist/2020.js'

const root = fileURLToPath(new URL('../../data/', import.meta.url))
const read = (name, dir = process.env.FLEX_HARDWARE_DATA || root) =>
  JSON.parse(readFileSync(join(dir, name + '.json')))
const catalogue = read('definitions/hardware')
const deck = read('assembly/fixtures')
const geometry = read('kinematics/anchors')
const { definitions, legacy } = catalogue

test('contract 2 rejects malformed device dimensions, addresses and coordinates', () => {
  const ajv = new Ajv({ strict: true })
  for (const [name, data, damage] of [
    ['hardware', catalogue, (c) => { c.definitions['flex.module.temperature-module-v2'].dimensionsMm.xDimension = 0 }],
    ['fixtures', deck, (d) => { d.cutouts.A4 = [0, 0, 0] }],
    ['anchors', geometry, (g) => { g.parts.grip.anchors.pinOne.pop() }],
  ]) {
    const check = ajv.compile(read('schemas/' + name + '.schema', root))
    assert.ok(check(data), JSON.stringify(check.errors))
    const bad = structuredClone(data)
    damage(bad)
    assert.equal(check(bad), false)
  }
})

test('10.1 candidate inventory, revision binding and physical contact frames', () => {
  const all = Object.values(definitions)
  const selected = kind => all.filter(x => x.kind === kind)
  assert.equal(selected('pipette').length, 33)
  assert.equal(selected('gripper').length, 4)
  assert.equal(selected('module').filter(m => m.status === 'active').length, 7)
  assert.equal(selected('module').filter(m => m.status === 'excluded').length, 4)
  assert.equal(Object.keys(deck.areas).length, 71)
  assert.equal(Object.keys(deck.byId).length, 21)
  assert.equal(Object.keys(deck.fixtures).length, 17)
  assert.deepEqual(deck.byId.thermocyclerModuleV2Front.groupsBySlot.B1,
    [{ A1: 'thermocyclerModuleV2Rear', B1: 'thermocyclerModuleV2Front' }])
  assert.equal(geometry.parts.grip.model, 'gripperV1.3')
  assert.deepEqual(geometry.parts.grip.joints.jaws.rangeMm, [60, 92])
  assert.deepEqual(geometry.parts.grip.anchors.jawCenter, [19.5, -74.325, -181.3])
  assert.deepEqual(geometry.parts.cycler.anchors.labwareSeat, [-20.005, 67.96, 10.96])
  assert.deepEqual(geometry.parts.stacker.anchors.labwareSeat, [161, 0, 31])
  assert.equal(selected('pipette').filter(p => p.model.endsWith('_em')).length, 2)
  for (const part of Object.values(geometry.parts)) {
    const d = definitions[part.id]
    assert.ok(['active', 'local'].includes(d.status))
    assert.equal(part.model, d.model)
    assert.equal(part.hardwareRevision, d.hardwareRevision)
    if (part.kind === 'pipette') assert.equal(d.hardwareRevision, '3_0')
  }
})

// SHA-256 of contract 1's measured geometry, read from lab-twin-studio
// 8b5ae874f5c72e0be2207954cb5175b6154c7fa9. No legacy checkout is needed.
const previous = {
  'flex.standard': 'd0672ba11afcb505f99fb5654c050e32e28a3a7584c87f3a2b2d4093b3ba75f0',
  'flex.gripper': '38ffc38ea4d7409e776ff3dea7b163f8834c5fb6ade40dd5e6a01783cb271abe',
  'flex.deck': 'efb80f01aa8177328c2f709482e2972050855b4f74391fd4d24903618584b6b9',
  'flex.fixture': '3e755d85c5eae99f6673f619b787641836a0ebf72e607b743e9b877fa2d8811b',
  'flex.module': '2a17972f0d16f87dd86361599034795d833862775f222676f3d7c9c5b9a7f50d',
  'flex.pipette': '95007cb22c47ff65846ecd7b16c63fd97b553e47603f07fb87840fc402f367ad',
}

function historicalGeometry(ids) {
  const d = definitions[ids[0]]
  switch (d.kind) {
    case 'robot':
      return geometry.mounts
    case 'gripper': {
      const { base, jawCenter, pinOne, pinTwo } = d.anchorsMm
      return [base, jawCenter, pinOne, pinTwo, d.jawWidthMm]
    }
    case 'fixture':
      return Object.fromEntries(ids.map(id => {
        const key = definitions[id].model
        const pairs = Object.entries(deck.byId[key].areasBySlot).map(([slot, list]) =>
          [slot, list.map(k => [k, deck.areas[k].positionMm, deck.areas[k].sizeMm])])
        return [key, Object.fromEntries(pairs)]
      }))
    case 'module': {
      const { maxStackerFillHeight, maxStackerRetrievableHeight, ...previousSize } = d.dimensionsMm
      return [previousSize, d.upstreamLabwareOffsetMm, d.upstreamSlotTransforms]
    }
    case 'pipette':
      return [d.channels, d.nominalCapacityUl, d.nozzlePositionsMm, d.nozzleRows, d.nozzleColumns,
        d.nozzleLayouts, d.fullTipRackConnectDistanceMm]
    default:
      assert.fail(d.kind)
  }
}

test('all 22 contract 1 hardware definitions retain their registered geometry', () => {
  assert.equal(Object.keys(legacy).length, 22)
  for (const [prefix, digest] of Object.entries(previous)) {
    const old = Object.fromEntries(Object.entries(legacy).filter(([id]) => id.startsWith(prefix))
      .map(([id, refs]) => [id, historicalGeometry(refs)]))
    const text = JSON.stringify(old, (_, v) => {
      if (v === null || typeof v !== 'object' || Array.isArray(v)) return v
      return Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]))
    })
    assert.equal(createHash('sha256').update(text).digest('hex'), digest, prefix)
  }
})
