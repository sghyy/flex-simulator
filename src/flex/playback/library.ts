import { t } from '../../i18n.ts'
import type { Assembly } from '../runtime/assembly.ts'
import { openLibraryStore } from './libraryStore.ts'
import { parseReplayJSON } from './replayFile.ts'
import { checkPreparation, requirements, verifiedProjection, type Preparation } from './requirements.ts'
import { describe, type ProtocolEntry } from './libraryEntry.ts'
import { showcase } from './showcase.ts'
import { makeRecording, type Recording } from './timeline.ts'
export type { Preparation } from './requirements.ts'

export type { ProtocolEntry } from './libraryEntry.ts'

async function identity(text: string) {
  // An unchanged re-import updates the existing row, but two versions under
  // the same filename must remain separately accessible.
  if (!crypto.subtle) return 'local-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return 'file-' + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
}

function missing() {
  return Error(t('未找到本地回放文件，请重新导入', 'Recording not found. Please import it again.'))
}

export type ProtocolLibrary = ReturnType<typeof createLibrary>

/** Only local recordings. The list is a compact projection, not a queue of
 * live sessions. A fresh movie is made on demand and owned by the player. */
export function createLibrary(changed: () => void = () => {}) {
  const demo = describe(makeRecording(showcase.source), showcase.source, showcase.filename, showcase.id, 0)
  const rows = new Map<string, ProtocolEntry>([[demo.id, demo]])
  const memory = new Map<string, string>()
  let store: Awaited<ReturnType<typeof openLibraryStore>> | undefined
  let persistent = false
  const ready = (async () => {
    try {
      const db = await openLibraryStore()
      const [saved, lastUsed] = await Promise.all([db.entries(), db.recent(demo.id)])
      for (const entry of saved) if (!entry.builtin) rows.set(entry.id, Object.freeze(entry))
      if (lastUsed) rows.set(demo.id, Object.freeze({ ...demo, lastUsed }))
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

  return {
    ready, get,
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
      const entry = requireEntry(id)
      const text = entry.builtin ? undefined : memory.get(id) ?? await store?.source(id)
      if (!entry.builtin && !text) throw missing()
      const movie = makeRecording(entry.builtin ? structuredClone(showcase.source) : parseReplayJSON(text!), entry.filename)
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
      rows.delete(id)
      changed()
      return true
    },
  }
}
