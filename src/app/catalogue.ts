import { openLibraryStore } from '../flex/playback/libraryStore'
import { showcase } from '../flex/playback/showcase'

// The launcher's list needs metadata only. Leave replay parsing and the
// recording source in the session, and never keep an idle DB handle open.
export async function catalogue() {
  const demo = {
    id:showcase.id, title:showcase.source.metadata.protocolName, filename:showcase.filename,
    builtin:true, importedAt:0, lastUsed:0,
  }
  const entries: {id:string;title:string;filename:string;builtin:boolean;importedAt:number;lastUsed?:number}[] = [demo]
  let available = false
  try {
    const db = await openLibraryStore()
    try {
      const [rows,recent] = await Promise.all([db.entries(),db.recent(demo.id)])
      demo.lastUsed = recent ?? 0
      entries.push(...rows.filter(r=>!r.builtin))
      entries.sort((a,b)=>(b.lastUsed ?? 0)-(a.lastUsed ?? 0)||b.importedAt-a.importedAt)
      available = true
    } finally { db.close() }
  } catch { /* The built-in demo and file chooser still work in private browsing. */ }
  return {
    entries, available,
    async remove(id: string) {
      if (id === demo.id) return
      const db = await openLibraryStore()
      try { await db.remove(id) } finally { db.close() }
    },
  }
}
