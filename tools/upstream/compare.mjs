// Run the observed cases in the renderer-free runtime. The reference file
// carries model/slot identities, never Python object addresses or random IDs.
import { strict as assert } from 'node:assert'
import { Flex } from '../../src/flex/api/flex.ts'
import { sessionCommands } from '../../src/flex/runtime/runSession.ts'
import { supportedCommands } from '../../src/flex/engine/engine.ts'
import { change } from '../../src/flex/runtime/assembly.ts'
import controls from '../../tests/reference/controls.json' with { type: 'json' }
import saved from '../../tests/reference/official.json' with { type: 'json' }
import baseline from '../../src/flex/baseline.json' with { type: 'json' }
import index from '../../data/compatibility/commands/index.json' with { type: 'json' }
import calls from '../../data/compatibility/mappings/index.json' with { type: 'json' }
import { pathToFileURL } from 'node:url'

// Normalize ephemeral timer IDs and verified session-local command keys. Parameter types, argument order,
// return values and engine results are compared without coercion.
export async function compareControls(reference = controls) {
  assert.equal(reference.commit, baseline.sourceCommit)
  assert.equal(reference.robotSoftware, baseline.robotSoftwareVersion)
  const flex = new Flex()
  const { session } = await flex.prepareRun({ positions: {} })
  const tasks = new Map()
  const ids = new Map()
  const normalized = (id) => {
    assert.ok(ids.has(id), 'Unknown task result')
    return ids.get(id)
  }
  const results = []
  await session.run(async (ctx) => {
    assert.equal(reference.apiLevel, String(ctx.api_version))
    for (const row of reference.cases) {
      const before = flex.engine.history.length
      const args = row.arguments
      let value
      switch (row.method) {
        case 'set_rail_lights':
          value = await ctx.set_rail_lights(args)
          assert.equal(ctx.rail_lights_on, args.on)
          break
        case 'comment':
          value = await ctx.comment(args)
          break
        case 'delay':
          value = await ctx.delay(args)
          break
        case 'create_timer': {
          const timer = await ctx.create_timer(args)
          assert.ok(!ids.has(timer.id))
          const id = 'task-' + (ids.size + 1)
          ids.set(timer.id, id)
          tasks.set(id, timer)
          value = { type: timer.constructor.name, id }
          break
        }
        case 'wait_for_tasks': {
          const list = args.tasks.map((id) => tasks.get(id))
          value = await ctx.wait_for_tasks({tasks:list})
          assert.ok(list.every((timer) => timer.done))
          break
        }
        default:
          assert.fail('Unsupported control fixture')
      }
      const commands = structuredClone(flex.engine.history.slice(before))
      for (const [i,cmd] of commands.entries()) {
        // The control fixture carries no run identity. Check the generated
        // key against both histories before comparing the portable fields.
        const entry = session.history[before + i]
        assert.equal(cmd.key, entry.id)
        assert.equal(entry.command.key, cmd.key)
        delete cmd.key
        if (cmd.result?.task_id) cmd.result.task_id = normalized(cmd.result.task_id)
        for (const record of [cmd.params, cmd.result])
          if (record?.task_ids) record.task_ids = record.task_ids.map(normalized)
      }
      assert.equal(row.error, null)
      assert.deepEqual(value ?? null, row.return)
      assert.deepEqual(commands, row.commands, row.method + ' trace mismatch')
      results.push({ method: row.method, commands, result: value ?? null })
    }
  })
  return results
}

export async function compare(reference = saved) {
  assert.equal(reference.commit, baseline.sourceCommit)
  assert.equal(reference.robotSoftware, baseline.robotSoftwareVersion)
  let state = {}
  // A reader starts seated in this virtual reference session; normal app
  // assembly presents the lid on the side dock after manual installation.
  for (const [slot, part] of [
    ['B1', 'cycler'],
    ['D1', 'shaker'],
    ['C3', 'reader'],
    ['extension', 'grip'],
  ]) {
    state = change(state, { kind: 'set', slot, part })
  }
  const flex = new Flex(state)
  const protocol = flex.createProtocolContext()
  assert.equal(reference.apiLevel, String(protocol.api_version))
  const reader = flex.deck.C3.module
  flex.engine.devices.commit(reader, { is_lid_on: true })
  const differences = []
  const results = []
  for (const entry of reference.cases) {
    const { slot, model, method } = entry
    const object = protocol.load_module(model, slot)
    const key = object.constructor.name + '.' + method
    assert.ok(['open_lid', 'close_lid', 'open_labware_latch', 'close_labware_latch'].includes(method))
    const start = flex.engine.history.length
    const value = await object[method]()
    const commands = flex.engine.history.slice(start).map((row, i) => {
      assert.equal(row.params.moduleId, object.id)
      assert.ok(index.commands[row.commandType])
      assert.ok(calls.methods[key].commands.includes(row.commandType))
      // The virtual fixture verifies the API transaction. It cannot certify
      // physical motion, which is checked separately on the rendered timeline.
      const { motion, key: displayKey, ...transaction } = row
      // The original module-only recorder omitted public command results.
      // Validate even the omitted fields before projecting its older shape.
      // There is no current pipette location anywhere in this fixture.
      if (entry.commands[i] && !Object.hasOwn(entry.commands[i], 'result')) {
        const legacyResult = row.commandType === 'heaterShaker/openLabwareLatch' ? { pipetteRetracted: true } : {}
        assert.deepEqual(transaction.result, legacyResult, key + ' command result mismatch')
        delete transaction.result
      }
      return { ...transaction, params: { moduleId: slot } }
    })
    assert.deepEqual(commands, entry.commands, key + ' command mismatch')
    assert.equal(value ?? null, entry.result, key + ' return mismatch')
    assert.equal(entry.error, null)
    assert.deepEqual(object.state, entry.state, key + ' state mismatch')
    results.push({ key, slot, commands, state: object.state, result: value ?? null })
    if (Object.keys(entry.state).some((k) => entry.state[k] !== entry.publicState[k]))
      differences.push({ key, engine: entry.state, publicGetter: entry.publicState })
  }
  for (const row of reference.rejected) {
    const count = flex.engine.history.length
    assert.throws(() => protocol.load_module(row.model, row.slot), { name: row.error })
    assert.deepEqual(flex.engine.history.slice(count), row.commands)
    assert.equal(flex.assembly, state)
  }
  return {
    commit: reference.commit,
    apiLevel: reference.apiLevel,
    results,
    rejections: reference.rejected.length,
    publicGetterDifferences: differences,
    controls: await compareControls(),
    capabilities: capabilities(reference),
  }
}
// The generated index describes upstream code. Only an explicit registration in
// the executable engine can make a command available in this simulator.
export function capabilities(reference = saved) {
  const verified = new Set(
    [...reference.cases, ...controls.cases].flatMap((row) => row.commands.map((c) => c.commandType)),
  )
  return {
    commands: Object.fromEntries(
      Object.entries(index.commands).map(([name, row]) => {
        const status = verified.has(name)
          ? 'reference-checked'
          : supportedCommands.includes(name)
            ? 'mechanical-subset'
            : sessionCommands.includes(name)
              ? 'session-only'
              : row.status === 'indexed'
                ? 'unimplemented'
                : row.status
        return [name, status]
      }),
    ),
    aliases: index.aliases,
    local: supportedCommands.filter((name) => name.startsWith('simulator/')),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(await compare(), null, 2))
