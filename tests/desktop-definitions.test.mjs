import assert from 'node:assert/strict'
import { test } from 'node:test'
import { collect, describe, missingDefinitions } from '../app-shell/definitions.cjs'

test('report only distinct missing definitions from analyzer messages, including nested causes',()=>{
  const a='Labware "sample" not found with version 2 in namespace "vendor".'
  const b='Labware definition for matching vendor/sample/3 not found.'
  const c='Unable to find a labware\n  definition for "sample", version 1, in the other namespace.'
  assert.deepEqual(missingDefinitions([{detail:a,errors:[{message:b}]},{detail:a},{message:c}]),
    ['other/sample/1','vendor/sample/2','vendor/sample/3'])
  assert.deepEqual(missingDefinitions('No labware found in bundle with load name item, namespace vendor, and version 1.'),['vendor/item/1'])
  for(const other of ['Labware with id test not found.', 'Bad labware definition','Missing CSV','SyntaxError',[],undefined])
    assert.deepEqual(missingDefinitions(other),[])
})

test('mixed selection preserves valid files, distinguishes identity conflicts and never passes bytes to the UI',()=>{
  const make=(ns,version,digest)=>({
    name:'same.json',digest,
    bytes:Buffer.from(JSON.stringify({schemaVersion:2,namespace:ns,parameters:{loadName:'fixture'},version,wells:{}})),
  })
  const map=new Map()
  const original=make('vendor',1,'a')
  const result=collect(map,[original,original,make('vendor',1,'b'),make('vendor',2,'c'),make('other',1,'d'),
    make('vendor',-1,'e'),{name:'invalid.json',bytes:Buffer.from('bad')},{name:'missing.json'},
    {name:'recording.json',bytes:Buffer.from('{"result":"ok"}')}])
  assert.deepEqual(result.files.map(f=>f.id),['vendor/fixture/1','vendor/fixture/2','other/fixture/1'])
  assert.deepEqual(result.issues.map(i=>i.reason),['duplicate','conflict','invalid','invalid','invalid','invalid'])
  assert.equal(map.get('vendor/fixture/1'),original)
  assert.doesNotMatch(JSON.stringify(result),/bytes|digest/)
  map.delete('vendor/fixture/1')
  assert.equal(collect(map,[make('vendor',1,'b')]).issues.length,0)
  assert.equal(describe(map).files.length,3)
})
