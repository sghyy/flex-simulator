import type { Recording } from './timeline.ts'
import type { Cue } from './cue.ts'
import { base } from '../runtime/assembly.ts'
import { commandMessage, interventionKind } from './semantics.ts'
import { decodeMount } from './layout.ts'
import { deckSnapshot, type DeckSnapshot } from './protocolDetails.ts'

export type RunIntervention = Readonly<{
  step: number
  message?: string
  waitedMs: number
} & (
  | { kind: 'pause' }
  | { kind: 'move'; name: string; labwareId: string; from: string; to: string; deck: DeckSnapshot }
  | { kind: 'fill' | 'empty'; name: string; slot: string; count?: number; moduleId?: string }
)>

const label = (s:unknown) => typeof s === 'string' && s.trim() ? s.trim() : undefined

function describe(movie:Recording, cue:Cue):RunIntervention | undefined {
  const c=cue.command, kind=interventionKind(c)
  if (!kind || !cue.pause || cue.issue) return
  const header={step:c.index+1, message:commandMessage(c), waitedMs:0}
  if (kind==='pause') return {...header,kind}
  const {layout}=movie, p=c.params
  const moduleSlot=(id:string) => {
    const slot=layout.modules.get(id)
    return slot && layout.moduleParts.get(id)==='stacker' ? slot[0]+'4' : slot ?? '—'
  }
  if (kind==='move') {
    const before=movie.motion.sample(cue.start).objects
    const slotOf=(id:string) => {
      const obj=before.get(id)
      if(obj?.offDeck)return 'offDeck'
      return obj?.slot ? base(obj.slot) : '—'
    }
    const dest=decodeMount(layout,p.newLocation)
    const to=dest.kind==='module' ? moduleSlot(dest.id) : dest.kind==='object' ? slotOf(dest.id) :
      dest.kind==='area' ? dest.name : dest.kind==='inventory' ? moduleSlot(dest.owner ?? '') : 'offDeck'
    const ware=layout.wares.get(p.labwareId)
    const name=label(ware?.definition.metadata?.displayName) ?? label(ware?.name) ?? '—'
    return {...header,kind,name,labwareId:p.labwareId,from:slotOf(p.labwareId),to,deck:deckSnapshot(movie,cue.start)}
  }
  // A stacker's description comes from the last declaration for that specific
  // tower. Do not pick up a later change or another tower's inventory.
  let name='—'
  for(let i=c.index-1;i>=0;i--){
    const old=movie.cues[i].command
    if(old.commandType!=='flexStacker/setStoredLabware'||old.params.moduleId!==p.moduleId) continue
    name=label(old.result.primaryLabwareDefinition?.metadata?.displayName)
      ?? label(old.params.primaryLabware?.loadName) ?? label(old.params.primaryLabwareURI) ?? '—'
    break
  }
  // The optional requested count is a target inventory, not the number
  // transferred. Prefer the recorded change, then the two known totals.
  const changed=kind==='fill' ? c.result.addedLabware : c.result.removedLabware
  const before=movie.modules.sample(cue.start).modules.get(p.moduleId)?.count
  const after=c.result.count
  const count=Array.isArray(changed) ? changed.length :
    before!==undefined && Number.isSafeInteger(after) ? (kind==='fill' ? after-before : before-after) : undefined
  return {...header,kind,name,moduleId:label(p.moduleId),slot:moduleSlot(p.moduleId),count:count!==undefined && count>=0 ? count : undefined}
}

/** Only one active prompt is held. The wait duration belongs to the observer,
 * so it continues while the device is still and never advances the recording. */
export function interventionReader(movie:Recording) {
  let active:Cue|undefined, entered=0, detail:RunIntervention|undefined
  return (waiting:Cue|undefined,now:number) => {
    if(waiting!==active){
      active=waiting
      entered=now
      detail=active ? describe(movie,active) : undefined
    }
    return detail && Object.freeze({...detail,waitedMs:Math.max(0,now-entered)})
  }
}
