import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { createSurfaceLayers, type SurfaceLayers } from '../visual/surfaceLayers.ts'
import type { Handoff } from '../motion/handoff.ts'
import type { ReplayLayout } from './layout.ts'
import type { Placement } from '../runtime/instances.ts'

/** UI corners belong to the scene, never to the moving object's branch. */
export function handoffProjection(root:Group,layout:ReplayLayout,shared?:SurfaceLayers){
  const layers=shared??createSurfaceLayers()
  const beam=new BoxGeometry(1,1,1)
  function reticle(name:string,color:number){
    const group=new Group()
    group.name=name
    const ink=new MeshBasicMaterial({color,transparent:true,opacity:.9,depthTest:false,depthWrite:false,toneMapped:false})
    for(const x of [-1,1])for(const y of [-1,1])for(const horizontal of [true,false]){
      const line=new Mesh(beam,ink)
      line.layers.set(1)
      line.renderOrder=7
      const w=horizontal?.16:.024,h=horizontal?.035:.22
      line.scale.set(w,.001,h)
      line.position.set(x*(1-w)/2,0,y*(1-h)/2)
      group.add(line)
    }
    function show(id:string,place:Placement){
      if(place.offDeck)return
      const {min,max}=layout.wares.get(id)!
      const [x,y,z]=place.position
      group.position.set((x+(min[0]+max[0])/2)/1000,(z+max[2]+2)/1000,-(y+(min[1]+max[1])/2)/1000)
      group.scale.set((max[0]-min[0]+6)/1000,1,(max[1]-min[1]+6)/1000)
      root.add(group)
    }
    return {show,clear:()=>group.removeFromParent(),dispose:()=>ink.dispose()}
  }
  const source=reticle('handoff-source',0x61beff),target=reticle('handoff-target',0x44ffd1)
  let owner:Group|undefined,oldY=0,visible=true
  function clear(){
    if(!owner)return
    owner.position.y=oldY
    owner.visible=visible
    owner=undefined
    source.clear()
    target.clear()
    layers.fade()
  }
  function apply(h:Handoff,node:Group){
    clear()
    owner=node
    oldY=node.position.y
    visible=node.visible
    source.show(h.id,h.from)
    target.show(h.id,h.to)
    if(!visible)return
    node.position.y+=h.lift/1000
    if(h.opacity===0){node.visible=false;return}
    layers.fade(node,h.opacity)
  }
  return {apply,clear,dispose(){
    clear()
    if(!shared)layers.dispose()
    beam.dispose()
    source.dispose()
    target.dispose()
  }}
}
