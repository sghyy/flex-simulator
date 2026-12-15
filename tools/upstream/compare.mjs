// Run the observed cases in the renderer-free runtime. The reference file
// carries model/slot identities, never Python object addresses or random IDs.
import { strict as assert } from 'node:assert'
import { Flex } from '../../src/flex/api/flex.ts'
import { supportedCommands } from '../../src/flex/engine/engine.ts'
import { change } from '../../src/flex/runtime/assembly.ts'
import saved from '../../tests/reference/official.json' with { type: 'json' }
import baseline from '../../src/flex/baseline.json' with { type: 'json' }
import index from '../../data/compatibility/commands/index.json' with { type: 'json' }
import calls from '../../data/compatibility/mappings/index.json' with { type: 'json' }
import { pathToFileURL } from 'node:url'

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
  assert.equal(reference.apiLevel, protocol.api_version)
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
    const commands = flex.engine.history.slice(start).map((row) => {
      assert.equal(row.params.moduleId, object.id)
      assert.ok(index.commands[row.commandType])
      assert.ok(calls.methods[key].commands.includes(row.commandType))
      return { ...row, params: { moduleId: slot } }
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
    capabilities: capabilities(reference),
  }
}
// The generated index describes upstream code. Only an explicit registration in
// the executable engine can make a command available in this simulator.
function capabilities(reference) {
  const verified = new Set(reference.cases.flatMap((row) => row.commands.map((c) => c.commandType)))
  return {
    commands: Object.fromEntries(
      Object.entries(index.commands).map(([name, row]) => {
        const status = verified.has(name)
          ? 'reference-checked'
          : supportedCommands.includes(name)
            ? 'mechanical-subset'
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
