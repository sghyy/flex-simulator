import type { ReplayLayout } from './layout.ts'
import type { StoredUnit } from '../motion/modules.ts'

// Keep only identities present in the recording. Count-only analyses can
// report inventory without authorizing a new scene object.
export function recordedUnit(layout:ReplayLayout, result:Record<string,any>, override?:number):StoredUnit|undefined {
  const ids = [result?.adapterLabwareId ?? result?.adapterId,
    result?.primaryLabwareId ?? result?.labwareId, result?.lidLabwareId ?? result?.lidId]
    .filter((id):id is string=>typeof id==='string' && !!id)
  const items=ids.map(id=>layout.wares.get(id))
  const base=items[0]
  if(!base || !base.definition || items.some(o=>!o)) return
  let height=0
  function overlap(i:number,below:number){
    const d=items[i]!.definition
    const offsets=d.stackingOffsetWithLabware ?? d.legacyStackingOffsetWithLabware
    const name=items[below]!.name
    return offsets?.[name]?.z ?? offsets?.default?.z ?? 0
  }
  for(let i=0;i<items.length;i++)height+=items[i]!.height-(i ? overlap(i,i-1) : 0)
  const pitch=height-(override ?? overlap(0,items.length-1))
  if(!Number.isFinite(pitch) || pitch<=0 || pitch>height) return
  return {root:base.instance, members:items.map(o=>o!.instance), pitch}
}

export function recordedStock(layout:ReplayLayout, records:unknown, existing:readonly StoredUnit[], override?:number){
  const list=existing.slice()
  const seen=new Set(list.map(o=>o.root))
  if(Array.isArray(records))for (const row of records) {
    const unit=recordedUnit(layout,row,override)
    if(unit && !seen.has(unit.root)){
      list.push(unit)
      seen.add(unit.root)
    }
  }
  return list
}
