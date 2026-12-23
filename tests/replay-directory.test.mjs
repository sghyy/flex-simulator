import test from 'node:test'
import assert from 'node:assert/strict'
import { directory, clips, readClip } from '../src/flex/playback/directory.ts'
import { loadClip } from '../src/flex/playback/clipLoaders.ts'
import { builtins } from '../src/flex/playback/builtins.ts'
import { createLibrary } from '../src/flex/playback/library.ts'

test('Every official title resolves to a starter or an isolated lazy recording',async()=>{
  assert.equal(directory.length,64)
  assert.equal(new Set(directory.map(r=>r.id)).size,directory.length)
  assert.equal(new Set(directory.map(r=>r.title)).size,directory.length)
  assert.deepEqual(Object.keys(loadClip).sort(),clips.map(r=>r.id).sort())
  assert.deepEqual(directory.filter(r=>!r.slug).map(r=>r.id).sort(),builtins.map(r=>r.id).sort())
  await assert.rejects(readClip('../outside'),/Unknown recording/)
  assert.deepEqual(clips.filter(r=>r.stopStep).map(r=>[r.title,r.stopStep]),[['IDT xGen EZ 48x',1365]])
})

for(const entry of clips) {
  test('Display clip matches the prepared index and supports seeking · '+entry.id,async()=>{
    const library=createLibrary()
    await library.ready
    assert.equal(library.get(entry.id),undefined)
    const movie=await library.recording(entry.id)
    assert.equal(movie.title,entry.title)
    assert.equal(movie.cues.length,entry.stopStep??entry.steps)
    assert.equal(Math.round(movie.duration),entry.durationMs)
    assert.equal(movie.layout.approximated.length,entry.approximate)
    const row=library.get(entry.id)
    assert.equal(row.labware.length,entry.wareCount)
    assert.equal(row.stop?.step,entry.stopStep)
    assert.ok(!row.hasParameters && !row.author && !row.description && row.builtin)
    assert.ok(movie.duration>0 && movie.cues.every(c=>!c.command.params.message && !c.command.params.profile && !c.command.params.profileElements))
    if(entry.stopStep)assert.equal(movie.cues.at(-1).command.status,'failed')
    for(const at of [0,movie.duration/2,movie.duration,0])assert.ok(movie.motion.sample(at))
  })
}
