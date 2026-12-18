import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { memberCapability, memberNames } from '../src/flex/core/capabilities.ts'

test('contract audit tests each subset member once in runtime-to-target direction', () => {
  const tool = fileURLToPath(new URL('../tools/upstream/contract-audit.mjs', import.meta.url))
  const report = JSON.parse(execFileSync(process.execPath, [tool, '--json'], { encoding: 'utf8' }))
  assert.match(report.direction, /Runtime member assignable to generated target/)
  assert.equal(report.total.declared, memberNames.length)
  assert.equal(report.total.missing, 0)
  assert.equal(report.total.mismatch, 0)
  const subset = memberNames.filter(name => memberCapability(name).status === 'subset')
  const rows = Object.values(report.classes).flatMap(group => group.members)
  assert.equal(rows.length, subset.length)
  assert.ok(rows.every(row => ['assignable', 'mismatch'].includes(row.fullResult)))
  assert.deepEqual(new Set(rows.map(row => row.name)), new Set(subset))
  for (const [summary, members] of [
    [report.total, rows],
    ...Object.entries(report.byKind).map(([kind, group]) => [group, rows.filter(row => row.kind === kind)]),
    ...Object.values(report.classes).map(group => [group, group.members]),
  ]) {
    assert.equal(summary.subset, members.length)
    assert.equal(summary.assignable, members.filter(row => row.result === 'assignable').length)
    assert.equal(summary.mismatch, members.filter(row => row.result === 'mismatch').length)
  }
  const comment = rows.find(row => row.name === 'ProtocolContext.comment')
  assert.match(comment.runtime, /msg: string/)
  assert.match(comment.target, /options: .*msg: string/)
  assert.equal(comment.result, 'assignable')
  assert.equal(rows.find(row => row.name === 'ProtocolContext.door_closed').result, 'assignable')
})
