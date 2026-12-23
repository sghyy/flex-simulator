import { loadClip } from './clipLoaders.ts'
import index from './directory.json' with { type:'json' }
import { t } from '../../i18n.ts'

// Five starter recordings share IDs with the instrument library. The remaining
// entries are display-only clips, never assembly presets or executable files.
export const directory = index
export const clips = index.filter(entry => entry.slug !== undefined)
const byId = new Map(clips.map(entry=>[entry.id,entry]))
export const clipInfo = (id:string)=>byId.get(id)

type Frame = [string, unknown, unknown, string]
type Data = {v:number; frames:Frame[]; pipettes:unknown[]; modules:unknown[]; labware:unknown[]; liquids:unknown[]}

export async function readClip(id:string) {
  const ref=clipInfo(id)
  if(!ref)throw Error('Unknown recording')
  try {
    // One Vite chunk per record, shared by web and the offline desktop app.
    // Decode into a fresh object so seeking cannot mutate a future replay.
    const {default:encoded}=await loadClip[id]()
    const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    const {v,frames,pipettes,modules,labware,liquids}:Data=await new Response(stream).json()
    if(v!==1 || frames.length!==(ref.stopStep??ref.steps))throw Error('Clip index mismatch')
    const commands=frames.map(([commandType,params,result,status],i)=>({id:String(i),commandType,params,result,status}))
    return {metadata:{protocolName:ref.title},commands,pipettes,modules,labware,liquids}
  } catch (cause) {
    throw Error(t('无法读取这条回放数据，请重新加载后再试。','Cannot load this recording. Reload to try again.'),{cause})
  }
}
