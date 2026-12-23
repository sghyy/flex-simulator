import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import directory from '../src/flex/playback/directory.json' with {type:'json'}

test('every built-in replay has its own compact WebP still',()=>{
  const root=new URL('../src/app/highlights/',import.meta.url)
  const names=readdirSync(root).sort()
  assert.deepEqual(names,directory.map(({id})=>'still-'+id+'.webp').sort())
  const seen=new Map()
  for(const name of names){
    const data=readFileSync(new URL(name,root))
    assert.equal(data.toString('ascii',0,4),'RIFF',name)
    assert.equal(data.toString('ascii',8,12),'WEBP',name)
    assert.equal(data.readUInt32LE(4)+8,data.length,name)
    // Keep the image out of the launcher's inline assets.
    assert.ok(data.length>4096 && data.length<=128*1024,name)
    const hash=createHash('sha256').update(data).digest('hex')
    assert.ok(!seen.has(hash),name+' duplicates '+seen.get(hash))
    seen.set(hash,name)
  }
})
