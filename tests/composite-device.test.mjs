import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Devices } from '../src/flex/runtime/devices.ts'
import { createDevice } from '../src/app/device.ts'
import { resolveDeckEdit } from '../src/flex/display/deck.ts'
import { change, serialize } from '../src/flex/runtime/assembly.ts'
import { animateDeckEdit } from '../src/flex/runtime/install.ts'

function setup(layout) {
  const tree = new Devices()
  tree.reconcile(
    Object.entries(layout).reduce((state, [slot, part]) => change(state, { kind: 'set', slot, part }), {}),
  )
  return tree
}

function edit(flex, slot, action, part) {
  const flow = animateDeckEdit(resolveDeckEdit(flex.assembly, slot, action, part))
  assert.equal(flow.skip().step, 'done')
  flex.reconcile(change(flex.assembly, flow.finish(flex.assembly)))
}

test('adding and removing the inner block retains the bound outer stacker and its hub', () => {
  const flex = setup({ A3: 'stacker', B3: 'stacker' })
  const tower = flex.deck.A4.module
  const other = flex.deck.B4.module
  const state = tower.state
  const port = tower.usbPort
  assert.equal(port, other.usbPort)
  assert.equal(tower.mount, 'A3')
  assert.equal(tower.bindingSlot, 'A4')
  assert.equal(flex.deck.A3.module, tower)
  assert.equal(flex.deck.A4.module, tower)
  edit(flex, 'A3', 'install', 'magnetic')
  assert.equal(flex.assembly.A3.part, 'stackerMagnetic')
  assert.equal(flex.assembly.A3.id, tower.id)
  assert.equal(flex.deck.A3.item, tower)
  const block = flex.deck.A3.module
  assert.notEqual(block.id, tower.id)
  assert.equal(block.parent, tower)
  assert.equal(block.assemblyParent, tower)
  assert.equal(tower.parent, 'A3')
  assert.equal(block.usbPort, undefined)
  assert.equal(flex.deck.A3.module, block)
  assert.equal(flex.deck.A4.module, tower)
  assert.equal(tower.model, 'flexStackerModuleV1')
  assert.equal(tower.state, state)
  assert.equal(tower.usbPort, port)
  assert.equal(tower.children[0], block)
  edit(flex, 'A3', 'remove', 'magnetic')
  assert.equal(block.valid, false)
  assert.throws(() => block.parent, /Detached/)
  assert.equal(tower.children.length, 0)
  assert.equal(tower.state, state)
  edit(flex, 'A3', 'install', 'magnetic')
  assert.notEqual(flex.deck.A3.module, block)
  assert.equal(block.valid, false)
})

test('D3 chute and covered chute changes retain the stacker object until removal', () => {
  for (const part of ['chute', 'chuteCovered']) {
    const flex = setup({ D3: 'stacker' })
    const tower = flex.deck.D4.module
    edit(flex, 'D3', 'install', part)
    assert.equal(flex.assembly.D3.part, part === 'chute' ? 'stackerChute' : 'stackerChuteCovered')
    assert.equal(flex.deck.D4.module, tower)
    assert.equal(flex.modules.length, 1)
    edit(flex, 'D3', 'remove', part)
    assert.equal(flex.deck.D4.module, tower)
    edit(flex, 'D4', 'remove', 'stacker')
    assert.equal(tower.valid, false)
  }
})

test('column 3 and column 4 have distinct parents and bindings after save and movement', () => {
  for (const carrier of ['stagingMagnetic', 'stackerMagnetic']) {
    const flex = setup({ A3: carrier, 'A3+': 'nest_96_wellplate_2ml_deep', A4: 'plain-200ul' })
    const tree = flex
    const block = flex.deck.A3.module
    const base = tree.at('A3')
    const plate = tree.at('A3+')
    assert.equal(block.assemblyParent, base)
    assert.equal(plate.parent, block)
    assert.equal(block.children[0], plate)
    assert.equal(flex.deck.A4.item.parent, base)
    assert.equal(tree.byId(block.id), block)
    assert.equal(flex.deck.A3.module, block)
    if (carrier === 'stackerMagnetic') {
      assert.equal(flex.deck.A4.module, base)
    } else {
      assert.equal(flex.deck.A4.module, undefined)
    }
    const value = serialize(flex.assembly)
    assert.deepEqual(Object.keys(JSON.parse(value).hardware), ['A3'])
    flex.reconcile(change(flex.assembly, { kind: 'restore', value }))
    flex.reconcile(change(flex.assembly, { kind: 'move', from: 'A3', to: 'B3' }))
    assert.equal(flex.deck.B3.module, block)
    assert.equal(block.mount, 'B3')
    assert.equal(flex.deck.A3.module, undefined)
  }
})

test('a saved hardware ID takes precedence over a derived magnetic child ID', () => {
  const flex = setup({ A3: 'stackerMagnetic', C1: 'magnetic' })
  const old = flex.deck.A3.module
  const file = JSON.parse(serialize(flex.assembly))
  file.hardware.C1.id = old.id
  flex.reconcile(change(flex.assembly, { kind: 'restore', value: JSON.stringify(file) }))
  assert.equal(old.valid, false)
  assert.equal(flex.deck.C1.module.id, old.id)
  assert.notEqual(flex.deck.A3.module.id, old.id)
  assert.equal(flex.deck.A3.module.assemblyParent, flex.deck.A4.module)
  assert.equal(flex.modules.length, 3)
})

test('closed reader cannot accept an edit until the mechanical control opens it', async () => {
  const { scene, toggle } = createDevice(setup({ C3: 'reader', extension: 'grip' }).assembly)
  const original = scene.assembly
  const request = { kind: 'set', slot: 'C3+', part: 'corning_96_wellplate_360ul_flat' }
  await toggle(original.C3.id)
  assert.throws(() => scene.prepare(request), { name: 'ReaderLidClosed' })
  assert.equal(scene.assembly, original)
  await toggle(original.C3.id)
  assert.equal(scene.prepare(request)['C3+'].part, request.part)
  assert.equal(scene.assembly, original)
})
