import { change, hardware, reservedBy, type Assembly } from '../runtime/assembly.ts'
import { type HardwareDifference, type HardwarePlan } from '../runtime/runSetup.ts'
import { matchDefinition, type DefinitionInput } from '../runtime/spatial.ts'
import type { Devices } from '../runtime/devices.ts'
import { CommandError } from '../engine/errors.ts'
import { deckAddress, objectReceipt, objectSeat, partFor, uriFor, type LoadRequest } from './objects.ts'
import { object, type Data } from './request.ts'

function fail(detail:string):never { throw new CommandError('InvalidAnalysis',detail) }

export type Placement = Readonly<{id:string;request:LoadRequest}>
export function validatePlacement(request:LoadRequest,id:string,record:Data|undefined,result:Data) {
  const p=request.params
  const location=p.location
  if (!record || !object(location) || !object(record.location) ||
      Object.keys(record.location).length!==1 || Object.keys(location).length!==1 ||
      Object.entries(location).some(([key,value])=>(record.location as Data)[key]!==value) ||
      record.definitionUri!==uriFor(request) || record.loadName!==p.loadName ||
      (record.displayName??null)!==('displayName' in p ? p.displayName??null : null) ||
      ('labwareId' in p && p.labwareId!==undefined && p.labwareId!==id) ||
      !object(result.definition)) fail('labware record')
  if (record.offsetId!=null || result.offsetId!=null) throw new CommandError('UnsupportedAnalysisState','offset')
  partFor(request)
  if (!('moduleId' in location || 'labwareId' in location)) deckAddress(location)
  return Object.freeze({id,request})
}

// A run consumes a dependency layout, not a preset. Replace only incompatible
// branches. Never reuse the child of a physically replaced carrier.
export function placeObjects(plan:HardwarePlan,items:readonly Placement[],modules:ReadonlyMap<string,string>):HardwarePlan {
  if (!items.length) return plan
  let next=plan.next
  const byId=new Map<string,string>()
  const occupied=new Set<string>()
  const requiredModules=new Set([...modules.values()].map(slot=>slot.endsWith('4')?slot[0]+'3':slot))
  const remove=(slot:string)=>{
    if (requiredModules.has(slot) || occupied.has(slot)) fail('conflicting placement')
    next=change(next,{kind:'set',slot,part:null})
  }
  for (const {id,request} of items) {
    const slot=objectSeat(next,request,(parent,kind)=>{
      const socket=(kind==='module'?modules:byId).get(parent)
      if (!socket) fail('unbound parent')
      return socket
    })
    if (occupied.has(slot)) fail('duplicate placement')
    const part=partFor(request)
    const blocking=reservedBy(next,slot)
    if (blocking) remove(blocking)
    if (next[slot] && next[slot]?.part!==part) remove(slot)
    if (!next[slot]) next=change(next,{kind:'set',slot,part})
    byId.set(id,slot)
    occupied.add(slot)
  }
  // A declared top surface cannot keep an undeclared cover from a prior run.
  for (const slot of occupied) {
    if (next[slot+'+'] && !occupied.has(slot+'+')) remove(slot+'+')
  }
  if (next===plan.next) return plan
  const changes:HardwareDifference[]=[]
  for (const slot of new Set([...Object.keys(plan.initial),...Object.keys(next)])) {
    const actual=plan.initial[slot], required=next[slot]
    if (actual?.id===required?.id && actual?.part===required?.part) {
      if (actual?.usbPort!==required?.usbPort)
        changes.push({slot,kind:'usb',actual:actual?.part,required:required?.part,actualPort:actual?.usbPort,requiredPort:required?.usbPort})
      continue
    }
    if (!actual) changes.push({slot,kind:'missing',required:required?.part})
    else if (!required) changes.push({slot,kind:hardware.includes(actual.part)?'extra':'blocked',actual:actual.part})
    else changes.push({slot,kind:'different',actual:actual.part,required:required.part})
  }
  changes.forEach(Object.freeze)
  return Object.freeze({initial:plan.initial,next,changes:Object.freeze(changes),ready:!changes.length})
}

// Compare origin metadata to the pinned geometry and actual graph. The
// analyzer's UUIDs remain local to the input and never become assembly IDs.
export function validateObjectResult(tree:Devices,id:string,raw:Data,ids:ReadonlyMap<string,string>) {
  const device=tree.byId(id)
  if (!device) fail('missing object')
  const ware=tree.spatial.labware(device)
  if (!ware || !ware.valid) fail('missing object definition')
  if (raw.definition!==undefined) matchDefinition(ware,raw.definition as DefinitionInput)
  const expected=objectReceipt(tree,device).locationSequence
  const rows=raw.locationSequence
  if (!Array.isArray(rows) || rows.length!==expected.length) fail('location sequence')
  for (const [i,entry] of expected.entries()) {
    const actual=rows[i]
    if (!object(actual) || actual.kind!==entry.kind) fail('location component')
    switch (entry.kind) {
      case 'onAddressableArea':
        if (actual.addressableAreaName!==entry.addressableAreaName) fail('addressable area')
        break
      case 'onModule':
        if (typeof actual.moduleId!=='string' || ids.get(actual.moduleId)!==entry.moduleId) fail('module parent')
        break
      case 'onLabware':
        if (typeof actual.labwareId!=='string' || ids.get(actual.labwareId)!==entry.labwareId ||
            (entry.lidId===undefined ? actual.lidId!=null :
              typeof actual.lidId!=='string' || ids.get(actual.lidId)!==entry.lidId)) fail('labware parent')
        break
      case 'onCutoutFixture': {
        const choices=actual.possibleCutoutFixtureIds
        if (actual.cutoutId!==entry.cutoutId || !Array.isArray(choices) || choices.length!==entry.possibleCutoutFixtureIds.length ||
            choices.some(k=>typeof k!=='string' || !entry.possibleCutoutFixtureIds.includes(k)) ||
            new Set(choices).size!==choices.length) fail('fixture')
        break
      }
    }
  }
}
