import { openLibraryStore } from '../flex/playback/libraryStore'
import { clips } from '../flex/playback/directory'
import { builtins } from '../flex/playback/builtins'
import type { ProtocolEntry } from '../flex/playback/libraryEntry'

// The launcher's list needs metadata only. Leave replay parsing and the
// recording source in the session, and never keep an idle DB handle open.
export async function catalogue() {
  const entries: (ProtocolEntry & {approximate?:number})[] = [...builtins]
  const extras=clips.map(({id,title,steps,durationMs,approximate,wareCount,stopStep})=>({
    id,title,steps:steps!,durationMs:durationMs!,approximate,wareCount,stopStep,
    builtin:true,filename:id+'.json',importedAt:0,hardware:[],deckSlots:[],labware:[],hasParameters:false,
  }))
  let available = false
  try {
    const db = await openLibraryStore()
    try {
      const [rows,recent] = await Promise.all([db.entries(),db.recentMany([...builtins,...extras].map(e=>e.id))])
      for (const [i,lastUsed] of recent.entries()) if(lastUsed) {
        if(i<builtins.length)entries[i]={...entries[i],lastUsed}
        else entries.push({...extras[i-builtins.length],lastUsed})
      }
      entries.push(...rows.filter(r=>!r.builtin))
      entries.sort((a,b)=>(b.lastUsed ?? 0)-(a.lastUsed ?? 0)||b.importedAt-a.importedAt)
      available = true
    } finally { db.close() }
  } catch { /* The built-in demos and file chooser still work in private browsing. */ }
  return {
    entries, extras, available,
    async remove(id: string) {
      if (builtins.some(entry=>entry.id===id)) return
      const db = await openLibraryStore()
      try { await db.remove(id) } finally { db.close() }
    },
  }
}
