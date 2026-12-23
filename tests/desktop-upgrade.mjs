// Use an isolated persistent profile across launches of the two localized installers.
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import path from 'node:path'

const seed = process.argv[2]==='seed'
const app = await _electron.launch({executablePath:process.env.FLEX_DESKTOP_EXE,
  args:['--user-data-dir='+path.join(process.env.RUNNER_TEMP,process.env.FLEX_TEST_PROFILE || 'upgrade-profile')]})
try {
  const page=await app.firstWindow()
  await page.locator('[data-mode=replay]').waitFor()
  assert.equal(page.url(),'flex://app/')
  const result=await page.evaluate(async seed=>{
    const key='upgrade-fixture'
    if(seed) localStorage.setItem(key,'saved')
    const source='{"metadata":{"name":"Upgrade fixture"}}'
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('flex-simulator-playback',1)
      req.onupgradeneeded=()=>{for(const name of ['entries','files','recent'])req.result.createObjectStore(name)}
      req.onsuccess=()=>resolve(req.result)
      req.onerror=()=>reject(req.error)
    })
    const value=await new Promise((resolve,reject)=>{
      const tx=db.transaction('files',seed?'readwrite':'readonly')
      const files=tx.objectStore('files')
      if(seed) files.put(source,key)
      const request=files.get(key)
      tx.oncomplete=()=>resolve(request.result)
      tx.onabort=()=>reject(tx.error)
    })
    db.close()
    return [localStorage.getItem(key),value===source]
  },seed)
  assert.deepEqual(result,['saved',true])
  console.log(seed?'Seeded':'Verified','local preferences and IndexedDB file across MSI upgrade')
} finally { await app.close() }
