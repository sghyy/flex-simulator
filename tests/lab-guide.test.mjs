import { showcase } from './fixtures/showcase.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { labChecklist } from '../src/ui/labChecklist.ts'
import { createLibrary } from '../src/flex/playback/library.ts'
import { openingAssembly } from '../src/flex/runtime/assembly.ts'

test('guide follows the device check across missing, conflicting and matching hardware',async()=>{
  const library=createLibrary()
  await library.ready
  const entry=(await library.importFile(new File([JSON.stringify(showcase.source)],showcase.filename))).entry
  const inspect=state=>labChecklist(entry,library.check(entry.id,state))
  const fresh=openingAssembly()
  assert.equal(inspect(fresh).next,'Instruments')
  assert.deepEqual(inspect(fresh).groups[1].items.map(x=>x.slot),['D2','B2'])
  const ready={...fresh,extension:{id:'gripper',part:'grip'}}
  assert.equal(inspect(ready).next,'Protocols')
  const conflict={...ready,B2:{id:'blocker',part:'magnetic'}}
  const result=inspect(conflict)
  assert.equal(result.next,'Deck')
  assert.equal(result.groups[1].missing,1)
  assert.deepEqual(result.groups[1].items.map(x=>x.slot).sort(),['B2','D2'])
  assert.equal(inspect(fresh).next,'Instruments')
  assert.deepEqual(Object.keys(fresh),['A3'])
})

test('guide checks only required positions and cannot promote an invalid check to ready',()=>{
  const empty={hardware:[],deckSlots:[],labware:[]}
  assert.equal(labChecklist(empty,{ready:true,problems:[]}).next,'Protocols')
  assert.equal(labChecklist(empty,{ready:false,problems:[]}).next,undefined)
})
