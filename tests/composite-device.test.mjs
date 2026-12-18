import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Flex, ModuleContext } from '../src/flex/api/flex.ts'
import { resolveDeckEdit } from '../src/flex/display/deck.ts'
import { change, serialize } from '../src/flex/runtime/assembly.ts'
import { animateDeckEdit } from '../src/flex/runtime/install.ts'

function setup(layout) {
  return new Flex(
    Object.entries(layout).reduce((state, [slot, part]) => change(state, { kind: 'set', slot, part }), {}),
  )
}

function edit(flex, slot, action, part) {
  const flow = animateDeckEdit(resolveDeckEdit(flex.assembly, slot, action, part))
  assert.equal(flow.skip().step, 'done')
  flex.engine.reconcile(flex.prepare(flow.finish(flex.assembly)))
}

test('adding and removing the inner block retains the bound outer stacker and its hub', () => {
  const flex = setup({ A3: 'stacker', B3: 'stacker' })
  const api = flex.createProtocolContext()
  const tower = api.load_module('flexStackerModuleV1', 'A4')
  const other = api.load_module('flexStackerModuleV1', 'B4')
  const state = tower.state
  const port = tower.usbPort
  assert.equal(port, other.usbPort)
  assert.equal(api.load_module('flexStackerModuleV1', 'A3'), tower)
  assert.equal(tower.mount, 'A3')
  assert.equal(tower.moduleSlot, 'A4')
  assert.equal(flex.deck.A3.module, tower)
  assert.equal(flex.deck.A4.module, tower)
  edit(flex, 'A3', 'install', 'magnetic')
  assert.equal(flex.assembly.A3.part, 'stackerMagnetic')
  assert.equal(flex.assembly.A3.id, tower.id)
  assert.equal(flex.deck.A3.item, tower)
  assert.equal(api.loaded_modules.A3, undefined)
  const block = api.load_module('magneticBlockV1', 'A3')
  assert.ok(block instanceof ModuleContext)
  assert.notEqual(block.id, tower.id)
  assert.equal(block.parent, 'A3')
  assert.equal(block.assemblyParent, tower)
  assert.equal(tower.parent, 'A4')
  assert.equal(flex.snapshot().hardware.find((entry) => entry.id === block.id).parent, tower.id)
  assert.equal(block.usbPort, undefined)
  assert.equal(flex.deck.A3.module, block)
  assert.equal(flex.deck.A4.module, tower)
  assert.equal(api.loaded_modules.A3, block)
  assert.equal(api.loaded_modules.A4, tower)
  assert.equal(api.loaded_modules.B4, other)
  assert.equal(tower.model, 'flexStackerModuleV1')
  assert.equal(tower.state, state)
  assert.equal(tower.usbPort, port)
  assert.equal(tower.children[0], block)
  assert.equal(flex.createProtocolContext().loaded_modules.A4, undefined)
  edit(flex, 'A3', 'remove', 'magnetic')
  assert.equal(block.valid, false)
  assert.throws(() => block.parent, /Detached/)
  assert.equal(tower.children.length, 0)
  assert.equal(api.loaded_modules.A3, undefined)
  assert.equal(api.loaded_modules.A4, tower)
  assert.equal(tower.state, state)
  assert.throws(() => api.load_module('magneticBlockV1', 'A3'), { name: 'ModuleNotLoadedError' })
  edit(flex, 'A3', 'install', 'magnetic')
  assert.notEqual(api.load_module('magneticBlockV1', 'A3'), block)
  assert.equal(block.valid, false)
})

test('D3 chute and covered chute changes retain the stacker object until removal', () => {
  for (const part of ['chute', 'chuteCovered']) {
    const flex = setup({ D3: 'stacker' })
    const api = flex.createProtocolContext()
    const tower = api.load_module('flexStackerModuleV1', 'D4')
    edit(flex, 'D3', 'install', part)
    assert.equal(flex.assembly.D3.part, part === 'chute' ? 'stackerChute' : 'stackerChuteCovered')
    assert.equal(flex.deck.D4.module, tower)
    assert.equal(flex.modules.length, 1)
    assert.equal(api.loaded_modules.D4, tower)
    edit(flex, 'D3', 'remove', part)
    assert.equal(flex.deck.D4.module, tower)
    edit(flex, 'D4', 'remove', 'stacker')
    assert.equal(tower.valid, false)
    assert.deepEqual(api.loaded_modules, {})
  }
})

test('column 3 and column 4 have distinct parents and bindings after save and movement', () => {
  for (const carrier of ['stagingMagnetic', 'stackerMagnetic']) {
    const flex = setup({ A3: carrier, 'A3+': 'nest_96_wellplate_2ml_deep', A4: 'plain-200ul' })
    const tree = flex.engine.devices
    const api = flex.createProtocolContext()
    const block = api.load_module('magneticBlockV1', 'A3')
    const base = tree.at('A3')
    const plate = tree.at('A3+')
    assert.equal(block.assemblyParent, base)
    assert.equal(plate.parent, block)
    assert.equal(block.children[0], plate)
    assert.equal(flex.deck.A4.item.parent, base)
    assert.equal(tree.byId(block.id), block)
    assert.equal(flex.deck.A3.module, block)
    if (carrier === 'stackerMagnetic') {
      assert.equal(api.load_module('flexStackerModuleV1', 'A4'), base)
      assert.equal(flex.deck.A4.module, base)
      assert.equal(api.loaded_modules.A3, block)
    } else {
      assert.equal(flex.deck.A4.module, undefined)
      assert.throws(() => api.load_module('flexStackerModuleV1', 'A4'), { name: 'ModuleNotLoadedError' })
    }
    const value = serialize(flex.assembly)
    assert.deepEqual(Object.keys(JSON.parse(value).hardware), ['A3'])
    flex.engine.reconcile(flex.prepare({ kind: 'restore', value }))
    assert.equal(api.loaded_modules.A3, block)
    flex.engine.reconcile(flex.prepare({ kind: 'move', from: 'A3', to: 'B3' }))
    assert.deepEqual(api.loaded_modules, {})
    assert.equal(flex.deck.B3.module, block)
    assert.equal(block.mount, 'B3')
    assert.equal(api.load_module('magneticBlockV1', 'B3'), block)
  }
})

test('malformed fourth-column names cannot alias an installed tower', () => {
  const api = setup({ A3: 'stackerMagnetic' }).createProtocolContext()
  for (const slot of ['A44', 'A34', 'A+4', 'A 4', 'A4 ', 'E4', '4', '', null, ['A4']]) {
    assert.throws(() => api.load_module('flexStackerModuleV1', slot), { name: 'ValueError' })
  }
  assert.throws(() => api.load_module('magneticBlockV1', 'A4'), { name: 'ValueError' })
  assert.deepEqual(api.loaded_modules, {})
})

test('a saved hardware ID takes precedence over a derived magnetic child ID', () => {
  const flex = setup({ A3: 'stackerMagnetic', C1: 'magnetic' })
  const old = flex.deck.A3.module
  const file = JSON.parse(serialize(flex.assembly))
  file.hardware.C1.id = old.id
  flex.engine.reconcile(flex.prepare({ kind: 'restore', value: JSON.stringify(file) }))
  assert.equal(old.valid, false)
  assert.equal(flex.deck.C1.module.id, old.id)
  assert.notEqual(flex.deck.A3.module.id, old.id)
  assert.equal(flex.deck.A3.module.assemblyParent, flex.deck.A4.module)
  assert.equal(flex.modules.length, 3)
})

test('prepare rejects configurations blocked by the current mechanical state', async () => {
  const flex = setup({ C3: 'reader', extension: 'grip' })
  const original = flex.assembly
  const request = { kind: 'set', slot: 'C3+', part: 'corning_96_wellplate_360ul_flat' }
  await flex.deck.C3.module.close_lid()
  assert.throws(() => flex.prepare(request), { name: 'ReaderLidClosed' })
  assert.equal(flex.assembly, original)
  await flex.deck.C3.module.open_lid()
  assert.equal(flex.prepare(request)['C3+'].part, request.part)
  assert.equal(flex.assembly, original)
})
