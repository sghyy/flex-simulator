import type { ProtocolEntry } from './libraryEntry.ts'

// Keep large JSON files out of the opening list. Each entry and its source
// are written or removed in one transaction, including under quota pressure.
export async function openLibraryStore(){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const opening=indexedDB.open('flex-simulator-playback',1)
    let blocked=false
    opening.onupgradeneeded=()=>{
      opening.result.createObjectStore('entries')
      opening.result.createObjectStore('files')
      opening.result.createObjectStore('recent')
    }
    opening.onsuccess=()=>blocked?opening.result.close():resolve(opening.result)
    opening.onerror=()=>reject(opening.error)
    opening.onblocked=()=>{blocked=true;reject(Error('Storage blocked'))}
  })
  db.onversionchange=()=>db.close()

  function read<T>(store:string,key?:string){
    return new Promise<T>((resolve,reject)=>{
      const source=db.transaction(store).objectStore(store)
      const request=key===undefined?source.getAll():source.get(key)
      request.onsuccess=()=>resolve(request.result)
      request.onerror=()=>reject(request.error)
    })
  }
  function write(stores:string[],perform:(tx:IDBTransaction)=>void){
    return new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(stores,'readwrite')
      tx.oncomplete=()=>resolve()
      tx.onabort=()=>reject(tx.error)
      try { perform(tx) } catch (error) { tx.abort();reject(error) }
    })
  }

  return {
    close:()=>db.close(),
    entries:()=>read<ProtocolEntry[]>('entries'),
    recent:(id:string)=>read<number|undefined>('recent',id),
    recentMany(ids:string[]){
      const store=db.transaction('recent').objectStore('recent')
      return Promise.all(ids.map(id=>new Promise<number|undefined>((resolve,reject)=>{
        const req=store.get(id)
        req.onsuccess=()=>resolve(req.result)
        req.onerror=()=>reject(req.error)
      })))
    },
    source:(id:string)=>read<string|undefined>('files',id),
    save:(entry:ProtocolEntry,text:string)=>write(['entries','files'],tx=>{
      tx.objectStore('entries').put(entry,entry.id)
      tx.objectStore('files').put(text,entry.id)
    }),
    use:(entry:ProtocolEntry)=>entry.builtin
      ?write(['recent'],tx=>tx.objectStore('recent').put(entry.lastUsed,entry.id))
      :write(['entries'],tx=>{
        const entries=tx.objectStore('entries')
        // Do not resurrect a recording removed in another tab.
        const lookup=entries.get(entry.id)
        lookup.onsuccess=()=>{
          const saved=lookup.result
          if(!saved)return
          const refreshed=saved.importedAt===entry.importedAt &&
            (saved.durationMs!==entry.durationMs || saved.stop?.step!==entry.stop?.step || saved.stop?.issue!==entry.stop?.issue)
          entries.put(refreshed ? entry : {...saved,lastUsed:entry.lastUsed},entry.id)
        }
      }),
    remove:(id:string)=>write(['entries','files'],tx=>{
      tx.objectStore('entries').delete(id)
      tx.objectStore('files').delete(id)
    }),
  }
}
