import { tools } from '../flex/runtime/assembly.ts'
import { hardwareRows, type Preparation, type Requirements } from '../flex/playback/requirements.ts'

// Keep the device's own match result. The guide only groups its display rows
// and adds the clear surfaces, including destinations later in the recording.
export function labChecklist(needs: Requirements, check: Preparation) {
  const rows = hardwareRows(needs,check)
  const present = new Set(rows.map(row=>row.slot))
  for (const slot of needs.deckSlots) if (!present.has(slot)) {
    rows.push({slot})
    present.add(slot)
  }
  const groups = (['Instruments','Deck'] as const).map(page=>{
    const items = rows.filter(row=>tools.includes(row.slot)===(page==='Instruments'))
    return {page,items,missing:items.filter(row=>row.problem).length}
  })
  const next = groups.find(group=>group.missing)?.page
  return {groups,next:check.ready ? 'Protocols' as const : next}
}
