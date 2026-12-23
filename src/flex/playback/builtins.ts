import index from './recordings/index.json' with { type:'json' }
import type { ProtocolEntry } from './libraryEntry.ts'

// Static JSON imports in the small entry modules work in both Node and
// Vite. A dynamic JSON assertion would reject Vite's JavaScript response.
// The catalogue and the device use one precomputed index. Starting playback
// loads only its data chunk. Never expose the module's shared JSON to a player.
export const builtins: readonly (ProtocolEntry & {slug:string; approximate:number})[] =
  index.map(row=>Object.freeze(row))
export const defaultRecording = builtins[0].id

export async function loadBuiltin(id:string) {
  switch(id) {
    case 'universal': return structuredClone((await import('./recordings/universal.ts')).default)
    case 'pierce': return structuredClone((await import('./recordings/pierce.ts')).default)
    case 'kapa': return structuredClone((await import('./recordings/kapa.ts')).default)
    case 'pickup': return structuredClone((await import('./recordings/pickup.ts')).default)
    case 'reader': return structuredClone((await import('./recordings/reader.ts')).default)
    default: throw Error('Unknown built-in recording')
  }
}
