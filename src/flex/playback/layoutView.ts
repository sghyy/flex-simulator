import { Group, InstancedMesh } from 'three'
import { createShapePool } from '../geometry/shell.ts'
import { labwareModel } from '../geometry/labwareLibrary.ts'
import type { ReplayLayout, ReplayWare } from './layout.ts'
import type { PlaybackMachine } from './viewTypes.ts'

// A recorded official revision may lack a compatible GLB. A custom
// namespace takes precedence over a coincidentally identical load name.
function shellFinish(ware: ReplayWare) {
  const namespace = ware.definition.namespace
  const official = namespace == null ? !!labwareModel(ware.name) : namespace === 'opentrons'
  return official ? 'official' : 'custom'
}

/** Add loose/unknown meshes without inserting foreign parts into the user's assembly. */
export async function createLayoutView(machine:PlaybackMachine,layout:ReplayLayout) {
  const added=new Map<ReplayWare,Group>()
  const pool=createShapePool()
  const dispose=()=>{
    for (const [ware,group] of [...added].reverse()) {
      if (machine.installed.get(ware.instance)===group) machine.installed.delete(ware.instance)
      group.removeFromParent()
      if (ware.part) group.traverse(item=>{if (item instanceof InstancedMesh) item.dispose()})
    }
    added.clear()
    pool.dispose()
  }
  try {
    for (const ware of layout.wares.values()) {
      let group=machine.installed.get(ware.instance)
      if (!group) {
        group=ware.part ? await machine.showroomPiece(ware.part,ware.slot??'') :
          ware.anchorOnly ? new Group() : pool.create(ware.profile!,shellFinish(ware))
        added.set(ware,group)
        group.name=ware.part??(ware.anchorOnly ? 'analysis-stack' : 'analysis-geometry')
        group.userData.instance=ware.instance
        group.userData.slot=ware.slot
        machine.installed.set(ware.instance,group)
        const slot=ware.parentId && layout.modules.get(ware.parentId)
        const parentWare=ware.parentId && layout.wares.get(ware.parentId)
        const parentId=(slot && layout.assembly[slot]?.id)||(parentWare && parentWare.instance)
        const parent=(layout.initial.has(ware.id) && parentId && machine.installed.get(parentId))||machine.root
        group.visible=!ware.offDeck
        parent.add(group)
      }
      group.visible=!ware.offDeck
      // Match the absolute file position, including optional per-instance offsets.
      const [x,y,z]=ware.position
      group.position.set(x/1000,z/1000,-y/1000)
      if (group.parent && group.parent!==machine.root) {
        machine.root.localToWorld(group.position)
        group.parent.worldToLocal(group.position)
      }
    }
    machine.root.updateWorldMatrix(true,true)
    return {dispose}
  } catch(error) {
    dispose()
    throw error
  }
}
