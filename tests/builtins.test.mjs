import test from 'node:test'
import assert from 'node:assert/strict'
import { builtins, loadBuiltin } from '../src/flex/playback/builtins.ts'
import { createLibrary } from '../src/flex/playback/library.ts'
import { describe } from '../src/flex/playback/libraryEntry.ts'

test('built-in catalogue is complete, read-only and works without IndexedDB',async()=>{
  const library=createLibrary()
  await library.ready
  assert.deepEqual(library.entries.map(e=>e.id),['universal','kapa','pierce','pickup','reader'])
  assert.equal(library.get('showcase'),undefined)
  await assert.rejects(loadBuiltin('unknown'))
  for(const {id} of builtins) assert.equal(await library.remove(id),false)
  await library.markUsed('pierce')
  assert.equal(library.entries[0].id,'pierce')
  assert.equal(createLibrary().get('pierce').lastUsed,undefined)
})

for (const {slug,approximate,...entry} of builtins) {
  test('published index, replay and end of timeline agree for '+slug,async()=>{
    const library=createLibrary()
    const raw=await loadBuiltin(entry.id)
    assert.equal(raw.result,'ok')
    assert.equal(raw.commands.length,entry.steps)
    assert.ok(!raw.files && !raw.protocolText && !raw.runTimeParameters)
    const movie=await library.recording(entry.id)
    assert.equal(movie.cues.length,entry.steps)
    assert.ok(movie.cues.every(c=>!c.issue))
    assert.equal(movie.layout.approximated.length,approximate)
    const row={...describe(movie,raw,entry.filename,entry.id,0),builtin:true}
    assert.deepEqual(JSON.parse(JSON.stringify(row)),entry)
    for(const t of [0,movie.duration/2,movie.duration,0])assert.ok(movie.motion.sample(t))
    assert.equal(library.check(entry.id,{}).ready,false)
    raw.commands.pop()
    assert.equal((await loadBuiltin(entry.id)).commands.length,entry.steps)
  })
}
