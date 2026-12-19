import { t } from '../../i18n.ts'
import { base, deck, hardware, labwareSlot, reservedBy, tools, type Assembly, type Instance } from '../runtime/assembly.ts'
import { hardwareRequirements, planHardware } from '../runtime/runSetup.ts'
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
type Problem=Readonly<{slot:string;expected?:string;actual?:string;kind:'missing'|'conflict'}>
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
  for(const cue of movie.cues){
    if(cue.issue || cue.command.commandType!=='moveLabware')continue
    note(movie.motion.sample(cue.end).objects.get(cue.command.params.labwareId))
  }
  return Object.freeze({hardware:Object.freeze(hardware),labware:Object.freeze(labware),
    deckSlots:Object.freeze([...deckSlots])})
}

/** Compares only requirements evidenced by the recording. A user USB choice
 * or an unused device on a free seat must not invalidate a visual replay. */
export function checkPreparation(needs:Requirements,state:Assembly):Preparation{
  const positions=Object.fromEntries(needs.hardware.map(({slot,part})=>[slot,part]))
  const problems:Problem[]=[]
  const add=(p:Problem)=>{
    if(!problems.some(previous=>previous.slot===p.slot))
      problems.push(Object.freeze({...p,expected:p.expected??positions[p.slot]}))
  }
  try{
    const plan=planHardware(state,{positions,scope:'dependencies'})
    for(const c of plan.changes){
      const blocked=reservedBy(state,c.slot)
      const actual=blocked?state[blocked]?.part:c.actual
      add({slot:c.slot,expected:c.required,actual,kind:c.kind==='missing'&&!actual?'missing':'conflict'})
    }
  }catch{
    // Declarations in the playable prefix may not form a valid static build.
    // Never report a failed comparison as a match.
    for(const {slot,part} of needs.hardware){
      const actual=state[reservedBy(state,slot)??slot]?.part
      if(part!==actual)add({slot,expected:part,actual,kind:actual?'conflict':'missing'})
    }
    if(!problems.length)add({slot:'Flex',kind:'conflict'})
  }
  for(const slot of needs.deckSlots){
    const seat=reservedBy(state,slot)??labwareSlot(state,slot)
    const actual=state[seat]?.part
    if(actual&&hardware.includes(actual))add({slot,actual,kind:'conflict'})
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
  const touched=new Set([...needs.deckSlots,...needs.hardware.map(item=>item.slot)])
  for(const {slot,part} of needs.hardware){
    if(part.startsWith('stacker'))touched.add(slot[0]+'4')
  }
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
