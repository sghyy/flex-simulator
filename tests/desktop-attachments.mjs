// Run with the bundled interpreter. Only the existing text-only display fixture
// is evaluated. No physical operations or user scripts are involved.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { analyze, snapshot } from '../app-shell/analysis.cjs'
import { validate, collect } from '../app-shell/definitions.cjs'

const python=process.argv[2]
assert.ok(python,'Pass the absolute path to the bundled Python executable')
const expected=JSON.parse(await readFile('app-shell/compatibility.json','utf8'))
const home=await mkdtemp(join(tmpdir(),'flex-version-'))
try {
  const actual=execFileSync(python,['-I','-B','-X','utf8','-c',[
    'from importlib.metadata import version',
    'from opentrons.protocol_api import MAX_SUPPORTED_VERSION',
    'print(version("opentrons"),version("opentrons-shared-data"),MAX_SUPPORTED_VERSION)',
  ].join('\n')],{encoding:'utf8',env:{...process.env,HOME:home,USERPROFILE:home}}).trim()
  assert.equal(actual,[expected.opentrons,expected.opentrons,expected.maxApiLevel].join(' '))
} finally { await rm(home,{recursive:true,force:true,maxRetries:3}) }

const root=execFileSync(python,['-I','-B','-X','utf8','-c',
  'from opentrons_shared_data import get_shared_data_root; print(get_shared_data_root())'],{encoding:'utf8'}).trim()
const signal=new AbortController().signal
function attachment(data,name='file.json'){
  const bytes=Buffer.from(data)
  return {name,bytes,digest:createHash('sha256').update(bytes).digest('hex')}
}
const fixtures=[]
for(const version of ['2','3']){
  const base=join(root,'labware','definitions',version)
  const folder=join(base,(await readdir(base)).sort()[0])
  const original=await readFile(join(folder,(await readdir(folder)).sort()[0]))
  fixtures.push(attachment(original),attachment(JSON.stringify({...JSON.parse(original),namespace:'display_test'})))
}
const bad=attachment('{"result":"ok"}')
const defs=new Map()
const checked=await validate(python,[...fixtures,bad],signal)
const selection=collect(defs,checked)
assert.deepEqual(selection.issues.map(i=>i.reason),['standard','standard','invalid'])
assert.equal(selection.files.length,2)
const fixture=await snapshot('tests/desktop/display.py','.py')
const source=attachment(fixture.bytes.toString().replace('"2.21"',JSON.stringify(expected.maxApiLevel)),fixture.name)
assert.notEqual(source.digest,fixture.digest)
const files=new Map([['labels',attachment('title\nhello\n','labels.csv')]])
const run=definitions=>analyze(python,source,{},files,signal,definitions)
const plain=await run()
assert.equal(plain.result.result,'ok')
assert.equal(plain.result.commands.some(c=>c.commandType==='comment'),true)
const attached=await run(defs)
assert.equal(attached.result.result,'ok')
assert.notEqual(plain.key,attached.key)
assert.equal((await run(new Map([...defs].reverse()))).key,attached.key)
console.log('Packaged schema validation, local file selection, display-only analysis and attachment identity passed.')
