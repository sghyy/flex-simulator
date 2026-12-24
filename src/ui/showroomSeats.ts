import {
  base, create, fixtures, occupiedSlots, options, primary, reservedBy, slots, validate,
  type Assembly, type Instance,
} from '../flex/runtime/assembly.ts'
import { sharedCarrier, splitFixture } from '../flex/runtime/sharedFixtures.ts'

// A shared plate has one physical owner but two independently editable faces.
// Use the same addressable-area rules as the device and protocol layouts.
type Seats = Record<string, string>
const inner = (slot:string) => slot[0]+'3'
const outer = (slot:string) => slot[0]+'4'

export function showroomSeats(state: Assembly): Seats {
  const seats: Seats = {}
  for (const [key, item] of Object.entries(state)) {
    if (!item) continue
    const root = base(key)
    const pair = splitFixture(root,state[root]?.part ?? '')
    if (root.endsWith('4')) seats[key+'+'] = item.part
    else if (!pair.outer) seats[key] = item.part
    else if (key !== root) seats[pair.inner ? key : key.slice(0,-1)] = item.part
    else {
      seats[outer(key)] = pair.outer
      if (pair.inner) seats[key] = pair.inner
    }
  }
  return seats
}

function address(key:string, seats:Seats) {
  const root = base(key)
  if (root.endsWith('4')) return root === key ? inner(root) : key.slice(0,-1)
  if (root.endsWith('3') && seats[outer(root)] && !fixtures[seats[root]]) return key+'+'
  return key
}

export function showroomOptions(state:Assembly, key:string, seats = showroomSeats(state)) {
  if (key.endsWith('+')) {
    if (!seats[key.slice(0,-1)]) return []
    return options(address(key,seats),state)
  }
  if (key.endsWith('4')) {
    const mount = inner(key)
    return options(mount,state).filter(p=>fixtures[p] && splitFixture(mount,p).outer===p)
  }
  return options(key,state).filter(p=>!fixtures[p] || !splitFixture(key,p).outer)
}

export function showroomSelection(state:Assembly, key:string) {
  const seats = showroomSeats(state)
  while (key.endsWith('+') && !showroomOptions(state,key,seats).length) key = key.slice(0,-1)
  return key
}

function plate(seats:Seats,row:string) {
  const part = seats[inner(row)]
  const outside = seats[outer(row)]
  return fixtures[part] ? sharedCarrier(inner(row),part,outside) : outside
}

// Resolve conflicts before touching any live assembly. A removal never
// implicitly removes the other half of an otherwise compatible plate.
function edit(state:Assembly, before:Seats, slot:string, part:string|null) {
  const seats = {...before}
  const owner = reservedBy(state,slot) ?? slot
  const target = part ? primary(slot,part) : owner
  function clear(key:string) {
    for (const k of Object.keys(seats)) if (k===key || k.startsWith(key+'+')) delete seats[k]
  }
  if (!part) clear(owner)
  else {
    seats[target] = part
    for (const k of occupiedSlots(target,part)) {
      const other = reservedBy(state,k) ?? k
      if (other!==target) clear(other)
      if (k.endsWith('3') && seats[outer(k)] && (k!==target || !plate(seats,k))) clear(outer(k))
    }
    if (target.endsWith('4')) {
      const adjacent = inner(target)
      const shared = reservedBy(state,adjacent)
      if (shared) clear(shared)
      if (!plate(seats,target)) clear(adjacent)
    }
  }

  // Assemble parents first. Keep the original instance (and hub/inventory)
  // when only its seat or the attached accessory has changed.
  const physical: Record<string,Instance> = {}
  const entries = Object.keys(seats).map(key=>({key,at:address(key,seats)}))
  entries.sort((a,b)=>a.at.length-b.at.length)
  for (const {key,at} of entries) {
    // For a shared fixture only the outer component owns the physical
    // instance. Loose labware in column 3 has its own seat one level up.
    if (key.endsWith('3') && seats[outer(key)] && fixtures[seats[key]]) continue
    const name = key.endsWith('4') ? plate(seats,key)! : seats[key]
    if (key.endsWith('+') && !options(at,physical).includes(name)) continue
    const old = before[key]===seats[key] ? state[address(key,before)] : undefined
    physical[at] = old?.part===name ? old : old && key.endsWith('4')
      ? Object.freeze({...old,part:name}) : create(name)
  }
  return validate(physical,state)
}

export type ShowroomEdit = {
  initial:Assembly
  next:Assembly
  selected:string
  removed:{slot:string; part:string; count?:number}[]
}

export function planShowroomEdit(initial:Assembly, slot:string, part:string|null): ShowroomEdit | undefined {
  const before = showroomSeats(initial)
  const owner = reservedBy(initial,slot) ?? slot
  if ((before[owner] ?? null)===part) return
  if (part && !showroomOptions(initial,slot,before).includes(part)) throw Error('该位置与所选部件不兼容')
  const next = edit(initial,before,slot,part)
  const after = showroomSeats(next)
  const removed: ShowroomEdit['removed'] = []
  for (const [key,old] of Object.entries(before)) {
    if (old===after[key]) continue
    if (key!==owner || (part && occupiedSlots(key,old).length>1 && primary(slot,part)!==key))
      removed.push({slot:key,part:old})
    const stock = key.endsWith('4') && initial[inner(key)]?.inventory
    if (stock) removed.push({slot:key,part:stock.part,count:stock.count})
  }
  let selected = part ? primary(slot,part) : slot.replace(/\+$/,'')
  if (part && !selected.endsWith('4') && !after[selected+'+'] && showroomOptions(next,selected+'+',after).length)
    selected += '+'
  return {initial,next,removed,selected}
}

export function changedPositions(previous:Assembly, next:Assembly) {
  const before = showroomSeats(previous), after = showroomSeats(next)
  const changed = new Set<string>()
  for (const key of new Set([...Object.keys(before),...Object.keys(after)])) {
    if (before[key] === after[key]) continue
    for (const seats of [before,after]) {
      if (seats[key]) for (const pos of occupiedSlots(base(key),seats[key])) changed.add(pos)
    }
  }
  for (const key of slots) if (key.endsWith('3') && previous[key]?.inventory !== next[key]?.inventory)
    changed.add(outer(key))
  return [...changed]
}
