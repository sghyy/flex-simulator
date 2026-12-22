import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { labels } from '../src/flex/runtime/assembly.ts'

test('each catalogue part has a compact WebP preview', () => {
  const root = new URL('../public/cards/', import.meta.url)
  const names = readdirSync(root).sort()
  assert.deepEqual(names, Object.keys(labels).map(k => k + '.webp').sort())
  let size = 0
  for (const name of names) {
    const data = readFileSync(new URL(name, root))
    assert.equal(data.toString('ascii', 0, 4), 'RIFF', name)
    assert.equal(data.toString('ascii', 8, 12), 'WEBP', name)
    assert.equal(data.readUInt32LE(4) + 8, data.length)
    size += data.length
  }
  assert.ok(size < 1024 ** 2, 'Card catalogue exceeds 1 MiB')
})
