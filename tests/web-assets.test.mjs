import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer, get } from 'node:http'
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { inventory, publish, compress, serveAssets } from '../scripts/web-assets.mjs'

test('content URLs change per file, and delivery preserves the exact model for each encoding', async t => {
  const root = mkdtempSync(join(tmpdir(),'flex-host-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'models/local'),{recursive:true})
  mkdirSync(join(root,'assets'))
  const file = 'models/local/device.glb', other = 'models/local/other.hdr'
  const raw = Buffer.from('model '.repeat(2000))
  writeFileSync(join(root,file),raw)
  writeFileSync(join(root,other),'old')
  const cover = 'models/local/gallery-cover.webp'
  writeFileSync(join(root,cover),'image')
  writeFileSync(join(root,'index.html'), 'url(/' + cover + ')')
  const first = inventory(root)
  writeFileSync(join(root,other),'new')
  const second = inventory(root)
  assert.equal(first[file],second[file])
  assert.notEqual(first[other],second[other])
  publish(root,second)
  assert.equal(readFileSync(join(root,'index.html'),'utf8'), 'url(/' + second[cover] + ')')
  const totals = compress(root)
  assert.ok(totals.br < totals.identity && totals.gzip < totals.identity)
  const serve = serveAssets(root)
  const server = createServer((req,res)=>serve(req,res,()=>res.end('entry')))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const request = (encoding, path=second[file]) => new Promise((resolve,reject)=>{
    get({host:'127.0.0.1',port:server.address().port,path:'/'+path,headers:{'Accept-Encoding':encoding}},res=>{
      const data = []
      res.on('data',b=>data.push(b))
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(data)}))
    }).on('error',reject)
  })
  for (const [accept,encoding,decode] of [
    ['gzip, br','br',brotliDecompressSync],
    ['gzip, br;q=0','gzip',gunzipSync],
    ['identity',undefined,b=>b],
  ]) {
    const {headers,body} = await request(accept)
    assert.equal(headers['content-encoding'],encoding)
    assert.equal(headers.vary,'Accept-Encoding')
    assert.match(headers['cache-control'],/immutable/)
    assert.deepEqual(decode(body),raw)
  }
  assert.equal((await request('identity;q=0')).status,406)
  assert.equal((await request('br','index.html')).headers['cache-control'],'no-cache')
  assert.equal((await request('br',second[other])).body.toString(),'new')
})

test('large atlas fragments reconstruct exactly and only edited fragments change URL', t => {
  const root = mkdtempSync(join(tmpdir(),'flex-atlas-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'models/local'),{recursive:true})
  const key = 'models/local/occlusion.bin'
  const bytes = Buffer.alloc(7397189,42)
  writeFileSync(join(root,key),bytes)
  const before = inventory(root)[key]
  bytes[1] = 9
  writeFileSync(join(root,key),bytes)
  const files = inventory(root)
  const after = files[key]
  assert.equal(after.length,4)
  assert.notEqual(before[0],after[0])
  assert.deepEqual(before.slice(1),after.slice(1))
  publish(root,files)
  const fragments = after.map(path => readFileSync(join(root,path)))
  assert.ok(fragments.every(b=>b.length <= 2 * 1024 * 1024))
  assert.ok(Buffer.concat(fragments).equals(bytes))
})
