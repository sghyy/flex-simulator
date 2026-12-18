import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Flex } from '../src/flex/api/flex.ts'
import { reviewAssembly } from './fixtures/reviewAssembly.mjs'
import { readFile } from 'node:fs/promises'

test('the product entry point has no test sequence, hash trigger or bundled run controller', async () => {
  const source = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /#motion|motionReview|reviewSequence|createProtocolRun|flexuniversaldemo/i)
})

for (const channels of [1, 8, 96])
  test('opening a static configuration creates no command or active session · ' + channels, () => {
    const initial = reviewAssembly(channels)
    const flex = new Flex(initial)
    assert.equal(flex.runSession, undefined)
    assert.equal(flex.engine.reserved, false)
    assert.equal(flex.engine.history.length, 0)
    assert.deepEqual(flex.assembly, initial)
    assert.equal(flex.pipettes.left.has_tip, false)
  })
