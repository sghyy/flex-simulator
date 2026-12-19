import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import test from 'node:test'
import {releaseStages, runStages} from '../scripts/audit-release.mjs'

test('release help and required options do not start the suite', () => {
  const cli = fileURLToPath(new URL('../scripts/audit-release.mjs', import.meta.url))
  const invoke = args => spawnSync(process.execPath, [cli, ...args], {encoding:'utf8'})
  const help = invoke(['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /--against/)
  const missing = invoke([])
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /Missing --manifest/)
})

// Only simulate the child reports. The integration run supplies real recordings.
function fixture(t) {
  const out = mkdtempSync(join(tmpdir(), 'flex release '))
  t.after(() => rmSync(out, {recursive:true, force:true}))
  const write = (name, data) => {
    const path = join(out, name)
    writeFileSync(path, JSON.stringify(data))
    return path
  }
  mkdirSync(join(out, 'batch'))
  const cases = [{sha256:'a'.repeat(64), initial:1}, {sha256:'b'.repeat(64)}]
  const commit = 'test-revision'
  const rows = cases.map(c => ({sha256:c.sha256, times:5}))
  const options = {out, source:out, python:process.execPath,
    manifest:write('manifest.json', {cases}), against:write('before.json', rows),
    sources:write('sources.json', {commit}), expected:write('expected.json', {commit, cases:{one:{}}})}
  const reports = {
    batch:{cases:[...cases, {kind:'synthetic'}], failures:[], duplicates:[]},
    transfers:{cases, failures:[], totals:{}},
    meshes:{cases:[cases[0]], skipped:['second'], failures:[], totals:{frames:8, backwards:2}},
    damage:{baseline:cases, edits:[{}], summary:{mutations:1, official:{}}, failures:[]},
    semantics:{reports:cases, commit, summary:{paired:1}},
    equivalence:rows,
  }
  write('official.json', {commit, reports:[{}, {}, {}]})
  const report = {stages:[]}
  const run = (stop = '') => runStages(releaseStages(options), out, report, () => {}, stage => {
    assert.ok(stage.args.includes(options.manifest))
    if (stage.name === stop) return {status:7}
    write(stage.report, reports[stage.name])
    return {status:0}
  })
  return {run, reports, report, options, write}
}

test('release records the matched sample count only after all six checks', t => {
  const {run, report} = fixture(t)
  run()
  assert.deepEqual(report.stages.map(x => x.name), ['batch','transfers','meshes','damage','semantics','equivalence'])
  assert.ok(report.stages.every(x => x.status === 'passed'))
  assert.deepEqual(report.stages.at(-1).summary, {files:2, samples:10, matched:true})
})

test('nonzero exit preserves previous results and prevents later checks', t => {
  const {run, report} = fixture(t)
  assert.throws(() => run('transfers'), /transfers.log/)
  assert.deepEqual(report.stages.map(x => x.status), ['passed','failed'])
  assert.equal(report.stages[1].exitCode, 7)
})

test('a successful process cannot hide missing cases or missing validation', t => {
  const {run, reports, report} = fixture(t)
  reports.meshes.cases = []
  assert.throws(() => run(), /Recording coverage mismatch/)
  assert.equal(report.stages.at(-1).name, 'meshes')
  const second = fixture(t)
  second.write('official.json', {commit:'test-revision', reports:[]})
  assert.throws(() => second.run(), /damage failed/)
})

test('a baseline from another corpus fails before running any stage', t => {
  const {run, options, report, write} = fixture(t)
  options.against = write('wrong.json', [{sha256:'0'.repeat(64)}])
  assert.throws(() => run(), /Recording coverage mismatch/)
  assert.deepEqual(report.stages, [])
})
