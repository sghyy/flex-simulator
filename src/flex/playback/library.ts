import { t } from '../../i18n.ts'
import type { Assembly } from '../runtime/assembly.ts'
import { openLibraryStore } from './libraryStore.ts'
import { identity, parseReplayJSON } from './replayFile.ts'
import { protocolDetails, type ProtocolDetails } from './protocolDetails.ts'
import { checkPreparation, requirements, verifiedProjection, type Preparation } from './requirements.ts'
import { describe, type ProtocolEntry } from './libraryEntry.ts'
import { clipInfo, readClip } from './directory.ts'
import { builtins, loadBuiltin } from './builtins.ts'
import { makeRecording, type Recording } from './timeline.ts'
export type { Preparation } from './requirements.ts'

export type { ProtocolEntry } from './libraryEntry.ts'

function missing() {
  return Error(t('未找到本地回放文件，请重新导入', 'Recording not found. Please import it again.'))
}

export type ProtocolLibrary = ReturnType<typeof createLibrary>

/** Only local recordings. The list is a compact projection, not a queue of
 * live sessions. A fresh movie is made on demand and owned by the player. */
export function createLibrary(changed: () => void = () => {}) {
  const rows = new Map<string, ProtocolEntry>(builtins.map(entry=>[entry.id,entry]))
  const memory = new Map<string, string>()
  // Keep the list and the existing IndexedDB schema small. Read detailed
  // values from the original file only when opening its onboard page.
  const details = new Map<string, ProtocolDetails>()
  const pending = new Map<string, Promise<void>>()
  let store: Awaited<ReturnType<typeof openLibraryStore>> | undefined
  let persistent = false
  const ready = (async () => {
    try {
      const db = await openLibraryStore()
      const [saved, lastUsed] = await Promise.all([db.entries(), Promise.all(builtins.map(entry=>db.recent(entry.id)))])
      for (const entry of saved) if (!entry.builtin) rows.set(entry.id, Object.freeze(entry))
      builtins.forEach((entry,i)=>{
        if (lastUsed[i]) rows.set(entry.id, Object.freeze({ ...entry, lastUsed:lastUsed[i] }))
      })
      store = db
      persistent = true
    } catch {
      // Browsers may deny IndexedDB for a local file or private window.
    }
    changed()
  })()

  function get(id: string) { return rows.get(id) }
  function requireEntry(id: string) {
    const entry = get(id)
    if (!entry) throw missing()
    return entry
  }

  async function source(entry: ProtocolEntry) {
    if (entry.builtin) return clipInfo(entry.id)?readClip(entry.id):loadBuiltin(entry.id)
    const text = memory.get(entry.id) ?? await store?.source(entry.id)
    if (!text) throw missing()
    return parseReplayJSON(text)
  }

  async function readDetails(id: string) {
    await ready
    const entry = requireEntry(id)
    const input = await source(entry)
    if (!rows.has(id)) return
    const movie = makeRecording(input, entry.filename)
    details.set(id, protocolDetails(movie, input))
    if (details.size > 6) details.delete(details.keys().next().value!)
    changed()
  }

  return {
    ready, get,
    detail(id: string) { return details.get(id) },
    ensureDetails(id: string): Promise<void> {
      if (details.has(id)) return Promise.resolve()
      const existing = pending.get(id)
      if (existing) return existing
      const task = readDetails(id).finally(() => pending.delete(id))
      pending.set(id, task)
      return task
    },
    get persistent() { return persistent },
    get entries(): readonly ProtocolEntry[] {
      return Object.freeze([...rows.values()].sort((a, b) =>
        (b.lastUsed ?? 0) - (a.lastUsed ?? 0) || b.importedAt - a.importedAt))
    },
    async importFile(file: File) {
      await ready
      const text = await file.text()
      const input = parseReplayJSON(text)
      const movie = makeRecording(input, file.name)
      const id = await identity(text)
      const entry = Object.freeze({ ...describe(movie, input, file.name, id, Date.now()), lastUsed: get(id)?.lastUsed })
      // Invalid imports never replace the previous row. A quota failure can
      // still be replayed in this tab, without discarding older saved files.
      if (store) {
        try { await store.save(entry, text); memory.delete(id) }
        catch { persistent = false; memory.set(id, text) }
      } else memory.set(id, text)
      rows.set(id, entry)
      changed()
      return { entry, movie }
    },
    check(id: string, state: Assembly): Preparation {
      return checkPreparation(requireEntry(id), state)
    },
    async recording(id: string, state?: Assembly): Promise<Recording> {
      await ready
      // Only explicit viewer selections load directory data. The lab keeps
      // its separate assembly requirements and starter list.
      if(!state && clipInfo(id)){
        const raw=await readClip(id)
        const movie=makeRecording(raw,id+'.json')
        rows.set(id,Object.freeze({...describe(movie,raw,id+'.json',id,0),builtin:true}))
        return movie
      }
      const entry = requireEntry(id)
      const movie = makeRecording(await source(entry), entry.filename)
      // Older entries may still describe a truncated movie. Refresh on open,
      // keeping desktop variant names and never parsing the whole list at startup.
      const last=movie.cues.at(-1)!
      const stop=last.issue ? {step:last.command.index+1,issue:last.issue} : undefined
      if (get(id)===entry && (entry.durationMs!==movie.duration || entry.stop?.step!==stop?.step ||
          entry.stop?.issue!==stop?.issue)) {
        rows.set(id, Object.freeze({ ...entry, ...requirements(movie), stop,
          steps: movie.count, durationMs: movie.duration }))
        changed()
      }
      return state ? verifiedProjection(movie, requirements(movie), state) : movie
    },
    async markUsed(id: string) {
      await ready
      const current = get(id)
      if (!current) return
      const entry = Object.freeze({ ...current, lastUsed: Date.now() })
      rows.set(id, entry)
      if (store && !memory.has(id)) {
        try { await store.use(entry) } catch { persistent = false }
      }
      changed()
    },
    async remove(id: string) {
      await ready
      const entry = get(id)
      if (!entry || entry.builtin) return false
      if (store) {
        try { await store.remove(id) }
        catch {
          persistent = false
          if (!memory.has(id)) { changed(); return false }
        }
      }
      memory.delete(id)
      details.delete(id)
      rows.delete(id)
      changed()
      return true
    },
  }
}
