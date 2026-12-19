import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {coverage,table} from '../scripts/audit-coverage.mjs'
import {catalogue,routeOf} from '../src/flex/playback/catalogue.ts'

test('pinned command names match the upstream union, including the single alias',()=>{
  const report=coverage()
  assert.equal(report.models,112)
  assert.equal(report.names,113)
  assert.deepEqual(report.rows.filter(x=>x.model==='WaitForResume').map(x=>x.type),['pause','waitForResume'])
  assert.equal(table(report),readFileSync(new URL('../docs/replay-coverage.md',import.meta.url),'utf8').replaceAll('\r',''))
  assert.equal(routeOf('constructor'),undefined)
  assert.equal(routeOf('custom'),'unsupported')
  const changed=new Map(catalogue)
  changed.delete('comment')
  assert.throws(()=>coverage(undefined,changed),/Unclassified/)
})

test('schema coverage never substitutes for independent sample evidence',()=>{
  const evidence={commands:{comment:2},verified:{comment:1}}
  const summary=coverage(evidence)
  const row=summary.rows.find(x=>x.type==='comment')
  assert.equal(row.played,2)
  assert.equal(row.verified,1)
  assert.equal(summary.rows.find(x=>x.type==='pause').played,0)
  assert.throws(()=>coverage({...evidence,verified:{comment:3}}),/Invalid check count/)
})
