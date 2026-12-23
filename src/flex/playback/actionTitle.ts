import type { ReplayQuery } from './query.ts'

type Action = ReturnType<ReplayQuery['getCurrentAction']>
const positioning = new Set(['moveToWell','moveToAddressableAreaForDropTip'])
const contact = new Set(['pickUpTip','dropTip','dropTipInPlace','aspirate','aspirateInPlace',
  'dispense','dispenseInPlace','touchTip','blowout','blowOutInPlace','liquidProbe','tryLiquidProbe'])
const cache = new WeakMap<ReplayQuery,{step:number;title:{label:string;en:string;first:number;last:number}}>()

// Share a headline only across adjacent, unambiguous positioning/contact
// pairs. Keep the original commands, timing, search and step controls intact.
function pair(a:Action,b:Action) {
  if (!a.actor || a.actor!==b.actor || !positioning.has(a.kind) || !contact.has(b.kind)) return false
  if ([a,b].some(row=>row.pause || row.issue || row.message || row.handoff || row.conditional)) return false
  if (a.kind==='moveToAddressableAreaForDropTip') return b.kind==='dropTipInPlace'
  return !!a.well && !!a.subject && (b.subject===a.subject || b.subject===b.actor) && (!b.well || a.well===b.well)
}

export function actionTitle(query:ReplayQuery,action:Action) {
  const cached=cache.get(query)
  if (cached?.step===action.step) return cached.title
  const next = positioning.has(action.kind) && query.getAction(action.step+1)
  const prev = contact.has(action.kind) && query.getAction(action.step-1)
  const start = prev && pair(prev,action) ? prev : action
  const end = next && pair(action,next) ? next : action
  const title = {first:start.step,last:end.step,label:end.label,en:end.en}
  cache.set(query,{step:action.step,title})
  return title
}
