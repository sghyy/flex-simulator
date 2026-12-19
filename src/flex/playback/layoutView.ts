import { BoxGeometry, ExtrudeGeometry, Group, InstancedMesh, Mesh, MeshStandardMaterial,
  Path, Shape } from 'three'
import type { ReplayLayout, ReplayWare } from './layout.ts'
import type { PlaybackMachine } from './types.ts'

// A definition without a matching asset still has real extents and often a
// full set of openings. Never silently substitute a different catalog model.
function outline(ware:ReplayWare) {
  const [x0,y0,z0]=ware.min, [x1,y1,z1]=ware.max
  const xy=new Shape()
  xy.moveTo(x0,y0)
  xy.lineTo(x0,y1)
  xy.lineTo(x1,y1)
  xy.lineTo(x1,y0)
  xy.closePath()
  for (const w of Object.values(ware.definition.wells??{}) as any[]) {
    const {x,y,diameter,xDimension,yDimension}=w
    const rx=(diameter??xDimension)/2,ry=(diameter??yDimension)/2
    if (!(rx>0 && ry>0 && x-rx>x0 && y-ry>y0 && x+rx<x1 && y+ry<y1)) continue
    const opening=new Path()
    if (diameter) opening.absarc(x,y,rx,0,Math.PI*2,false)
    else {
      opening.moveTo(x-rx,y-ry)
      opening.lineTo(x+rx,y-ry)
      opening.lineTo(x+rx,y+ry)
      opening.lineTo(x-rx,y+ry)
      opening.closePath()
    }
    xy.holes.push(opening)
  }
  const group=new Group()
  const depth=z1-z0
  const shell=new Mesh(new ExtrudeGeometry(xy,{depth,curveSegments:8,bevelEnabled:false}),
    new MeshStandardMaterial({color:0xcbdce6,roughness:0.43}))
  shell.rotation.x=-Math.PI/2
  shell.scale.setScalar(0.001)
  shell.position.y=z0/1000
  group.add(shell)
  if (xy.holes.length) {
    const floor=Math.min(0.8,depth/3)
    const liner=new Mesh(new BoxGeometry((x1-x0)*0.00099,floor/1000,(y1-y0)*0.00099),
      new MeshStandardMaterial({color:0x687e8d,roughness:0.6}))
    liner.position.set((x1+x0)/2000,(z0+floor/2)/1000,-(y1+y0)/2000)
    group.add(liner)
  }
  group.traverse(node=>{
    if (node instanceof Mesh) {
      node.castShadow=true
      node.receiveShadow=true
      node.layers.set(1)
    }
  })
  return group
}

/** Add loose/unknown meshes without inserting foreign parts into the user's assembly. */
export async function createLayoutView(machine:PlaybackMachine,layout:ReplayLayout) {
  const added=new Map<ReplayWare,Group>()
  const dispose=()=>{
    for (const [ware,group] of [...added].reverse()) {
      if (machine.installed.get(ware.instance)===group) machine.installed.delete(ware.instance)
      group.removeFromParent()
      // Only the procedural geometry is owned here. GLBs share pooled materials.
      for (const piece of group.children) {
        if (!ware.part && piece instanceof Mesh) {
          piece.geometry.dispose()
          piece.material.dispose()
        }
      }
      if (ware.part) group.traverse(item=>{if (item instanceof InstancedMesh) item.dispose()})
    }
    added.clear()
  }
  try {
    for (const ware of layout.wares.values()) {
      let group=machine.installed.get(ware.instance)
      if (!group) {
        group=ware.part ? await machine.showroomPiece(ware.part,ware.slot??'') :
          ware.anchorOnly ? new Group() : outline(ware)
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
