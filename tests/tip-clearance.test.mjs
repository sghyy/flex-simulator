import test from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { home } from '../src/flex/motion/gantry.ts'
import { planTip } from '../src/flex/motion/tip.ts'
import { obstacles } from '../src/flex/motion/obstacles.ts'
import bounds from '../data/visual/tip-clearance.json' with { type: 'json' }

function fixture(items) {
  let assembly = {}
  for (const [slot, part] of Object.entries({ left: 'head200', ...items }))
    assembly = change(assembly, { kind: 'set', slot, part })
  const flex = new Flex(assembly)
  const d = flex.engine.devices
  const head = d.at('left')
  return { flex, d, head }
}

test('a partial array can clear a low adjacent mesh but not another rack at the same height', async () => {
  for (const [side, layout, well, nozzle] of [
    ['C3', 'Column1', 'A12', 'A1'],
    ['C1', 'Column12', 'A1', 'A12'],
    ['B2', 'RowH', 'A1', 'H1'],
  ]) {
    const { flex, d, head } = fixture({ C2: 'plain-50ul', [side]: 'filter-50ul' })
    const before = d.assembly,
      rack = d.at('C2').labware
    const command = { commandType: 'pickUpTip', id: head.id, slot: 'C2', well, nozzle, layout }
    await assert.rejects(flex.engine.execute(command), {
      name: 'TipPathObstructed',
      slot: side,
      mount: 'left',
      phase: 'vertical',
      part: 'instrument',
    })
    assert.equal(before, d.assembly)
    assert.deepEqual(flex.engine.pose, home)
    assert.equal(flex.engine.busy, false)
    assert.equal(d.spatial.heldTips(head).length, 0)
    assert.ok(rack.wells().every((w) => w.has_tip))
    const other =
      side === 'C3'
        ? { nozzle: 'A12', well: 'A1', layout: 'Column12' }
        : { nozzle: 'A1', well: 'A12', layout: 'Column1' }
    await flex.engine.execute({ ...command, ...other })
    await flex.engine.execute({ ...command, ...other, commandType: 'dropTip' })
    assert.ok(rack.wells().every((w) => w.has_tip))
  }
  const { d, head } = fixture({ C2: 'plain-50ul', C3: 'magnetic' })
  assert.doesNotThrow(() => planTip(d, head.id, 'C2', 'A12', 'A1', true, 'Column1'))
})

test('respect the actual higher child of a neighbouring stack, without treating the whole tower as a wall', () => {
  for (const occupied of [false, true]) {
    const { d, head } = fixture({
      C2: 'plain-50ul',
      C3: 'stacker',
      ...(occupied ? { 'C3+': 'plain-50ul' } : {}),
    })
    const path = () => planTip(d, head.id, 'C2', 'A12', 'A1', true, 'Column1')
    if (occupied) assert.throws(path, { name: 'TipPathObstructed', slot: 'C3+' })
    else assert.doesNotThrow(path)
  }
})
test('the moving clearance bands are finite and match the complete nozzle envelope', () => {
  assert.equal(Object.keys(bounds).length, 17)
  for (const boxes of Object.values(bounds))
    for (const box of boxes) {
      assert.equal(box.length, 6)
      assert.ok(box.every(Number.isFinite))
      for (let axis = 0; axis < 3; axis++) assert.ok(box[axis] <= box[axis + 3])
    }
  const { d, head } = fixture({ B1: 'cycler', A2: 'plain-50ul' })
  assert.ok(obstacles(d).some((o) => o.slot === 'B1' && o.box[5] > 200))
  const p = planTip(d, head.id, 'A2', 'A1', 'A12', true, 'Column12')
  assert.equal(p.matches.length, 8)
  // The expanded head crosses the left rim but stops short of the open lid.
  const y = d.spatial.worldMm(head, p.at(p.contactMs).pose)[1]
  const edge = y + Math.max(...bounds.head200.map((b) => b[4]))
  assert.ok(
    obstacles(d)
      .filter((o) => o.slot === 'B1' && o.box[5] > 200)
      .every((o) => o.box[1] > edge),
  )
})
