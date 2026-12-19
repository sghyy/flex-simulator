import { t } from '../../i18n.ts'
import { base, deck, hardware, labwareSlot, reservedBy, slots, tools, type Assembly, type Instance } from '../runtime/assembly.ts'
import { hardwareRequirements } from '../runtime/runSetup.ts'
import { completeFixture, providesFixture, splitFixture } from '../runtime/sharedFixtures.ts'
import { recordedSpace } from './space.ts'
import type { Recording } from './timeline.ts'

export type HardwareRow=Readonly<{slot:string;part:string}>
export type LabwareRow=Readonly<{id:string;name:string;slot?:string;initial:boolean;offDeck:boolean}>
export type Requirements=Readonly<{
  hardware:readonly HardwareRow[]
  labware:readonly LabwareRow[]
  /** Plain deck surfaces needed at any time, including later arrivals and destinations. */
  deckSlots:readonly string[]
}>
type Problem=Readonly<{slot:string;expected?:string;actual?:string;actualSlot?:string;kind:'missing'|'conflict'}>
export type Preparation=Readonly<{ready:boolean;problems:readonly Problem[]}>

function displayName(value:unknown) {
  return typeof value==='string' && value.trim() ? value.trim() : undefined
}

/** Use the recorded initial tree. In a completed analysis, top-level labware
 * locations are the FINAL positions and include objects not yet on stage. */
export function requirements(movie:Recording):Requirements{
  const {layout}=movie
  const hardware=Object.entries(hardwareRequirements(layout.assembly).positions)
    .map(([slot,part])=>Object.freeze({slot,part}))
  const deckSlots=new Set<string>()
  const labware:LabwareRow[]=[]
  function note(location?:{slot?:string;offDeck:boolean;parentId?:string}){
    if(!location?.slot || location.offDeck || location.parentId)return
    const seat=base(location.slot)
    if(deck.includes(seat))deckSlots.add(seat)
  }
  for(const [id,ware] of layout.wares){
    const initial=layout.initial.get(id)
    const cue=ware.declaredAt==null?undefined:movie.cues[ware.declaredAt]
    const arrival=initial??(cue&&!cue.issue?movie.motion.sample(cue.end).objects.get(id):undefined)
    if(!arrival)continue
    note(arrival)
    // The anchor of a lid stack is not an additional physical item.
    if(ware.anchorOnly)continue
    const name=displayName(ware.definition.metadata?.displayName)??displayName(ware.name)??id
    const slot=arrival.slot?base(arrival.slot):undefined
    labware.push(Object.freeze({id,name,slot:arrival.offDeck?undefined:slot,
      initial:!!initial,offDeck:arrival.offDeck}))
  }
  for(const {issue,command,end} of movie.cues){
    if(issue)continue
    const {commandType,params}=command
    if(commandType==='moveLabware')note(movie.motion.sample(end).objects.get(params.labwareId))
    // Some recorded addresses are visited without leaving an object there.
    // Non-slot addresses such as fixtures are already covered by the layout.
    if((commandType==='moveToAddressableArea'||commandType==='moveToAddressableAreaForDropTip')&&
       deck.includes(params.addressableAreaName))deckSlots.add(params.addressableAreaName)
  }
  return Object.freeze({hardware:Object.freeze(hardware),labware:Object.freeze(labware),
    deckSlots:Object.freeze([...deckSlots])})
}

// Stored entries describe physical carriers. Expand them on read so saved
// recordings and new imports use the same public addresses on both screens.
function logicalHardware(needs:Pick<Requirements,'hardware'>):HardwareRow[]{
  return needs.hardware.flatMap(({slot,part})=>{
    const {inner,outer}=splitFixture(slot,part)
    return [
      ...(inner?[{slot,part:inner}]:[]),
      ...(outer?[{slot:slot[0]+'4',part:outer}]:[]),
    ]
  })
}

export function hardwareRows(needs:Pick<Requirements,'hardware'>,check:Preparation){
  const rows:{slot:string;part?:string;problem?:Problem}[]=logicalHardware(needs)
  for(const problem of check.problems){
    const row=rows.find(row=>row.slot===problem.slot)
    if(row)row.problem=problem
    else rows.push({slot:problem.slot,part:problem.expected,problem})
  }
  return rows
}

// A requirement can be blocked by the neighbour's second seat, or it can
// itself need an occupied second seat. Report both against the requested
// position. Neither case creates a separate requirement for an empty slot.
function occupant(state:Assembly,requested:Assembly,slot:string,expected?:string):HardwareRow|undefined{
  const root=slot.endsWith('4')?slot[0]+'3':slot
  const owner=reservedBy(state,root)
  if(owner)return {slot:owner,part:state[owner]!.part}
  const current=state[root]?.part
  if(current&&hardware.includes(current)){
    const {inner,outer}=splitFixture(root,current)
    const part=slot===root?inner:outer
    if(part)return {slot,part}
    // The opposite half is only a blocker if the parts cannot share a plate.
    if(expected&&completeFixture(root,current,expected)===expected)
      return {slot:inner?root:root[0]+'4',part:current}
  }else if(current&&expected)return {slot:root,part:current}
  if(expected){
    const other=slots.find(s=>state[s]&&reservedBy(requested,s)===root)
    if(other)return {slot:other,part:state[other]!.part}
  }
}

/** Match only the tools and usable areas required by the recording. The
 * separate exact-layout comparison plans edits, USB rewiring and removals.
 * Those edits are not independent preparation problems. */
export function checkPreparation(needs:Requirements,state:Assembly):Preparation{
  const requested=Object.fromEntries(needs.hardware.map(({slot,part})=>[slot,{id:slot,part}]))
  const positions=new Map<string,string|undefined>(logicalHardware(needs).map(({slot,part})=>[slot,part]))
  for(const slot of needs.deckSlots)if(!positions.has(slot))positions.set(slot,undefined)
  const problems:Problem[]=[]
  for(const [slot,expected] of positions){
    const installed=occupant(state,requested,slot,expected)
    const actual=installed?.part
    if(!installed&&!expected)continue
    if(installed?.slot===slot&&expected&&providesFixture(slot,installed.part,expected))continue
    problems.push(Object.freeze({slot,expected,actual,kind:actual?'conflict':'missing',
      ...(installed&&installed.slot!==slot?{actualSlot:installed.slot}:{})}))
  }
  return Object.freeze({ready:!problems.length,problems:Object.freeze(problems)})
}

/** Project a matching user's equipment without taking ownership of it. A
 * participating device keeps its temporary mesh id, so a joint animated during
 * replay cannot leak back into the user's assembly on exit. */
export function verifiedProjection(movie:Recording,needs:Requirements,state:Assembly):Recording{
  const checked=checkPreparation(needs,state)
  if(!checked.ready)throw Error(t('配置不匹配','Configuration mismatch')+' · '+checked.problems.map(p=>p.slot).join(', '))
  const draft:Record<string,Instance>={}
  const touched=new Set([...needs.deckSlots,...logicalHardware(needs).map(item=>item.slot)])
  const recorded=movie.layout.assembly
  for(const [slot,item] of Object.entries(state)){
    if(!item)continue
    if(tools.includes(slot)||hardware.includes(item.part)){
      const temp=recorded[slot]
      draft[slot]=temp&&(hardware.includes(temp.part)||tools.includes(slot))
        ?Object.freeze({...item,id:temp.id}):item
    }else if(!touched.has(base(slot)))draft[slot]=item
  }
  // A third-column surface may be the child of an additional shared
  // fixture. Keep the physical coordinates and shift the attachment depth
  // only when the recording did not already include that carrier.
  const shared=new Set(needs.deckSlots.filter(slot=>
    labwareSlot(draft,slot)!==slot && labwareSlot(recorded,slot)===slot))
  const seat=(slot:string)=>shared.has(base(slot)) ? slot+'+' : slot
  function remap<T extends {slot?:string}>(objects:ReadonlyMap<string,T>){
    const next=new Map(objects)
    for(const [id,node] of objects){
      if(node.slot && seat(node.slot)!==node.slot)next.set(id,{...node,slot:seat(node.slot)})
    }
    return next
  }
  // Include each supported opening object only once. Projected custom models
  // and later arrivals come from layout.wares in exactly the same way as quick mode.
  for(const [slot,item] of Object.entries(recorded)){
    if(!item || hardware.includes(item.part)||tools.includes(slot))continue
    const target=seat(slot)
    if(!draft[target])draft[target]=item
  }
  const layout={...movie.layout,assembly:Object.freeze(draft)}
  const motion={...movie.motion}
  if(shared.size){
    layout.initial=remap(layout.initial)
    layout.wares=remap(layout.wares)
    motion.sample=ms=>{
      const frame=movie.motion.sample(ms)
      return {...frame,objects:remap(frame.objects)}
    }
  }
  return {...movie,layout,motion,...recordedSpace(layout,motion)}
}
