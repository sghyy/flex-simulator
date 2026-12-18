import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as api from '../src/flex/api/flex.ts'
import { supportedCommands } from '../src/flex/engine/engine.ts'
import { sessionCommands } from '../src/flex/runner/runSession.ts'
import {
  commandCapability, commandNames, memberCapability, memberNames, guardedApi,
  requireMember, requireCommand, UnsupportedCapabilityError,
} from '../src/flex/core/capabilities.ts'
import upstream from '../data/compatibility/api/index.json' with { type: 'json' }
import schema from '../data/compatibility/commands/index.json' with { type: 'json' }
import mappings from '../data/compatibility/mappings/index.json' with { type: 'json' }

test('regeneration is deterministic, and every API member has a typed declaration and exact provenance', () => {
  const tool = fileURLToPath(new URL('../tools/upstream/contracts.mjs', import.meta.url))
  execFileSync(process.execPath, [tool, '--check'])
  const text = readFileSync(new URL('../src/flex/core/interfaces.generated.ts', import.meta.url), 'utf8')
  const file = ts.createSourceFile('catalog.ts', text, ts.ScriptTarget.ES2022, true)
  const interfaces = new Map(file.statements.filter(ts.isInterfaceDeclaration).map(node => [node.name.text, node]))
  assert.equal(interfaces.get('ApiContracts').members.length, 48)
  assert.equal(interfaces.get('CommandContracts').members.length, 112)
  assert.equal(interfaces.get('CommandByName').members.length, 113)
  assert.deepEqual(new Set(memberNames), new Set(Object.keys(mappings.methods)))
  const counts = { method: 0, property: 0, setter: 0 }
  for (const [klass, cls] of Object.entries(upstream.classes)) {
    const type = interfaces.get(klass)
    assert.ok(type, klass)
    for (const [name, spec] of Object.entries(cls.members)) {
      const id = klass + '.' + name
      const item = memberCapability(id)
      const row = type.members.find(n => n.name.text + (ts.isSetAccessor(n) ? '.setter' : '') === name)
      assert.ok(row, id)
      const kind = ts.isGetAccessor(row) ? 'property' : ts.isSetAccessor(row) ? 'setter' : 'method'
      assert.equal(kind, spec.kind, id)
      counts[kind]++
      assert.equal(item.kind, kind)
      assert.equal(item.source, spec.source)
      assert.equal(item.requires, spec.requires ?? null)
      assert.equal(item.mapping, mappings.methods[id].status)
      assert.deepEqual(item.candidateCommands, mappings.methods[id].commands)
      assert.ok(Object.isFrozen(item) && Object.isFrozen(item.candidateCommands))
      assert.ok(item.execution && item.owner && item.status)
      if (kind === 'method') {
        const options = row.parameters[0]
        assert.deepEqual(options?.type.members.map(n => n.name.text) ?? [], spec.params.map(p => p.name), id)
        if (item.execution !== 'query') assert.equal(row.type.typeName.text, 'Promise', id)
      }
    }
  }
  assert.deepEqual(counts, { method: 213, property: 162, setter: 33 })
})

test('all registered commands retain canonical identities and engine support is explicit', () => {
  assert.equal(commandNames.length, 113 + 1 + 2)
  for (const [name, canonical] of Object.entries(schema.aliases)) {
    const item = commandCapability(name)
    assert.equal(item.canonical, canonical)
    assert.equal(item.origin, 'schema')
    assert.equal(item.request, schema.commands[canonical].request)
    assert.equal(item.source, schema.commands[canonical].execute ?? schema.commands[canonical].source)
    assert.ok(Object.isFrozen(item) && item.execution && item.owner)
  }
  assert.equal(requireCommand('pause').canonical, 'waitForResume')
  assert.equal(requireCommand('pause').execution, 'manual')
  assert.equal(requireCommand('simulator/openDoor').origin, 'local')
  assert.equal(commandCapability('barcodePeripheral/scanBarcode').origin, 'source-only')
  assert.equal(commandCapability('magneticModule/engage').status, 'not-applicable')
  assert.equal(commandCapability('unsafe/engageAxes').status, 'internal')
  const registered = new Set(commandNames.map(commandCapability).filter(c => c.status === 'subset').map(c => c.canonical))
  assert.deepEqual(registered, new Set([...supportedCommands, ...sessionCommands]))
  assert.throws(() => requireCommand('barcodePeripheral/scanBarcode'), UnsupportedCapabilityError)
  assert.throws(() => requireCommand('toString'), { code: 'UnsupportedCapability', reason: 'unknown' })
})

test('availability is conservative about object identity, accessor kind and API gates', () => {
  assert.equal(requireMember('ThermocyclerContext.model').declared, 'ModuleContext.model')
  assert.equal(memberCapability('VacuumModuleContext.model', '2.30').status, 'outside-version')
  assert.equal(memberCapability('MagneticModuleContext.model').status, 'not-applicable')
  assert.equal(memberCapability('MagneticBlockContext.model').status, 'subset')
  assert.equal(memberCapability('RobotContext.open_gripper_jaw', '2.21').status, 'outside-version')
  assert.equal(memberCapability('ProtocolContext.load_module').status, 'subset') // removal note concerns an option
  assert.equal(memberCapability('ProtocolContext.create_timer', '2.26').status, 'outside-version')
  assert.equal(memberCapability('ProtocolContext.create_timer', '2.27').status, 'subset')
  assert.equal(memberCapability('ProtocolContext.deck', '2.14').status, 'outside-version')
  assert.equal(memberCapability('ProtocolContext.deck', '2.32').status, 'outside-version')
  assert.equal(memberCapability('ProtocolContext.deck', '2.3x').status, 'outside-version')
  assert.equal(memberCapability('ProtocolContext.__proto__'), undefined)
  assert.equal(memberCapability('AbsorbanceReaderContext.is_lid_on').status, 'subset')
  assert.equal(memberCapability('Well.has_tip').status, 'subset')
  assert.equal(memberCapability('Well.has_tip.setter').status, 'not-applicable')
  assert.equal(memberCapability('ProtocolContext.load_module').execution, 'binding')
  assert.equal(commandCapability('loadModule').status, 'subset')
  assert.equal(commandCapability('loadPipette').status, 'subset')
  assert.equal(commandCapability('loadModule').execution,'binding')
  assert.equal(commandCapability('custom').status, 'unimplemented')
  assert.throws(() => requireMember('ProtocolContext.deck', '2.32'), { reason: 'outside-version' })
  assert.throws(() => requireMember('ModuleContext.missing'), { reason: 'unknown' })
})

test('reviewed surface exists at runtime, including own data fields and inherited accessors', () => {
  const fields = new Set(['ProtocolContext.deck', 'ProtocolContext.api_version', 'ProtocolContext.robot', 'Labware.is_tiprack',
    'Labware.load_name', 'Well.well_name', 'Well.parent'])
  for (const name of memberNames) {
    const info = memberCapability(name)
    if (info.status !== 'subset' || fields.has(name)) continue
    const [klass, attr] = name.split('.')
    let descriptor
    for (let p = api[klass]?.prototype; p && !descriptor; p = Object.getPrototypeOf(p))
      descriptor = Object.getOwnPropertyDescriptor(p, attr)
    assert.ok(descriptor, name)
    assert.equal(typeof (info.kind === 'method' ? descriptor.value : info.kind === 'setter' ? descriptor.set : descriptor.get), 'function', name)
  }
})

test('opt-in guard blocks unsupported getters, setters and calls before dispatch without replacing registry objects', () => {
  const flex = new api.Flex()
  const original = flex.createProtocolContext()
  const ctx = guardedApi('ProtocolContext', original)
  assert.equal(ctx.robot, original.robot)
  assert.equal(String(ctx.api_version), '2.31')
  assert.ok(ctx.is_simulating())
  assert.throws(() => ctx.move_lid(), { reason: 'unimplemented', capability: 'ProtocolContext.move_lid' })
  assert.throws(() => ctx.api_version = '2.29', { reason: 'read-only' })
  assert.throws(() => guardedApi('ProtocolContext', original, '2.20').robot, { reason: 'outside-version' })
  assert.throws(() => guardedApi('Well', {}).has_tip, { reason: 'unbound' })
  let calls = 0
  const view = guardedApi('Well', {
    get has_tip() { return false },
    set has_tip(_) { calls++ },
    get geometry() { calls++ },
  })
  assert.equal(view.has_tip, false)
  assert.throws(() => view.has_tip = true, { reason: 'not-applicable' })
  assert.throws(() => view.geometry, { reason: 'not-applicable' })
  assert.equal(calls, 0)
  assert.equal(flex.engine.history.length, 0)
})
