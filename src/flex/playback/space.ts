import { Devices } from '../runtime/devices.ts'
import { spaceIndex, spatialSnapshot } from '../runtime/space.ts'
import type { ReplayLayout } from './layout.ts'
import type { ScenePose } from '../motion/actions.ts'

/** A single attachment tree feeds both the internal movie and read-only
 * presentation queries. Generated mesh IDs stay private to the projection. */
export function recordedSpace(layout:ReplayLayout, motion:{sample:(ms:number)=>ScenePose}){
  // The assembly may contain a GLB for an opening object. Its file ID and
  // sampled parent replace that static mesh registration in all tree queries.
  const hardware=new Devices(),aliases=new Map<string,string>()
  const meshIds=new Set(Array.from(layout.wares.values(),w=>w.instance))
  hardware.reconcile(Object.fromEntries(Object.entries(layout.assembly).filter(([,obj])=>obj&&!meshIds.has(obj.id))))
  for(const [id,slot] of [...layout.modules,...layout.pipettes]){
    const part=layout.moduleParts.get(id)
    const obj=(part==='magnetic' && hardware.blockAt(slot))||hardware.at(slot)
    if(obj)aliases.set(obj.id,id)
  }
  const parts=new Map(hardware.all.map(d=>[aliases.get(d.id)??d.id,d.part]))
  const index=spaceIndex([...parts.keys(),...layout.wares.keys()],id=>{
    const geometry=layout.wares.get(id)
    return {part:geometry?.part??parts.get(id),geometry}
  })
  const hardwareId=(mount:string)=>{
    const item=hardware.at(mount)
    return item && (aliases.get(item.id)??item.id)
  }
  function instances(ms:number){
    const frame=motion.sample(ms)
    return hardware.snapshot(frame.pose,aliases,frame.objects)
  }
  function spaceAt(ms:number){
    return spatialSnapshot(instances(ms),index)
  }
  return {instances,spaceAt,hardwareId}
}
