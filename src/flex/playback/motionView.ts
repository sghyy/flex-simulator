import { Group, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three'
import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import registration from '../../../data/visual/registration.json' with { type: 'json' }
import hw from '../data/hardware.ts'
import { createGantry } from '../visual/gantry.ts'
import { projectJoint } from '../visual/jointProjection.ts'
import { createSurfaceLayers, type SurfaceLayers } from '../visual/surfaceLayers.ts'
import type { PlaybackMachine } from './viewTypes.ts'
import type { ReplayLayout } from './layout.ts'
import { carryProjection } from './carryPreview.ts'
import { handoffProjection } from './handoffView.ts'
import type { createMotionTrack } from './motion.ts'
import type { Side, TipGroup, Vacancies } from '../motion/tips.ts'
import type { LiquidSample } from './liquidTypes.ts'
import { createLiquidView } from './liquidView.ts'

type Track=ReturnType<typeof createMotionTrack>
const sides: Side[]=['left','right']
const hidden=new Matrix4().makeScale(0,0,0)

function rackProjection(source:Group,layers:SurfaceLayers) {
  // Share the GLB geometry and materials. Preserve every original instance
  // matrix so that a seek before a pickup restores precisely the same rack.
  const batches=source.children.filter((m):m is InstancedMesh => m instanceof InstancedMesh && m.name.startsWith('tips.'))
    .map(mesh=>({mesh,matrices:Array.from({length:mesh.count},(_,index)=>{
      const matrix=new Matrix4()
      mesh.getMatrixAt(index,matrix)
      return matrix
    })}))
  let previous:ReadonlySet<number>|undefined
  function update(empty?:ReadonlySet<number>) {
    if(empty===previous)return
    for(const {mesh,matrices} of batches) {
      previous?.forEach(i=>{if(!empty?.has(i) && matrices[i])mesh.setMatrixAt(i,matrices[i])})
      empty?.forEach(i=>{if(!previous?.has(i)&&matrices[i])mesh.setMatrixAt(i,hidden)})
      mesh.instanceMatrix.needsUpdate=true
    }
    previous=empty
  }
  function mount(tips:TipGroup,red:MeshBasicMaterial,yellow:MeshBasicMaterial,diagnostics:boolean) {
    const node=new Group()
    node.name='replay-tips'
    for(const appearance of ['normal','ghost','extra','conflict'] as const) {
      const items=tips.matches.filter(m=>diagnostics ? m.appearance===appearance : appearance==='normal' && !!m.entity)
      if(!items.length)continue
      for(const {mesh,matrices} of batches) {
        const material=appearance==='normal'?layers.original(mesh):appearance==='extra'?yellow:red
        const copy=new InstancedMesh(mesh.geometry,material,items.length)
        copy.name='replay-tip-'+appearance
        if(appearance==='normal')copy.userData.replayMouths=items.map(item=>item.active?item.name:'')
        copy.layers.mask=mesh.layers.mask
        copy.receiveShadow=mesh.receiveShadow
        copy.castShadow=mesh.castShadow && appearance!=='ghost' && appearance!=='conflict'
        items.forEach(({index,mouth},i)=>{
          // An out-of-rack preview reuses a template transform only. It
          // never borrows a live tip or writes into that template's seat.
          const template=index<0 ? 0 : index
          const [x,y,z]=hw.seatsMm[template]
          const translation=new Matrix4().makeTranslation((mouth[0]-x)/1000,(mouth[2]-z)/1000,(y-mouth[1])/1000)
          copy.setMatrixAt(i,translation.multiply(matrices[template]))
        })
        copy.computeBoundingSphere()
        node.add(copy)
      }
    }
    return node
  }
  return {update,mount}
}

function tipProjection(machine:PlaybackMachine,layout:ReplayLayout,layers:SurfaceLayers) {
  const red=new MeshBasicMaterial({color:0xff3944,transparent:true,opacity:0.56,depthWrite:false,toneMapped:false})
  const yellow=new MeshBasicMaterial({color:0xffb51b,toneMapped:false})
  const racks=new Map<string,ReturnType<typeof rackProjection>>()
  const mounted:Partial<Record<Side,Group>>={}
  for(const [id,ware] of layout.wares) {
    const node=machine.installed.get(ware.instance)
    if(node?.children.some(child=>child instanceof InstancedMesh && child.name.startsWith('tips.')))
      racks.set(id,rackProjection(node,layers))
  }
  const active=sides.map(side=>{
    const owner=machine.installed.get(layout.assembly[side]?.id??'')
    const ejector=owner?.children.find(child=>/^ejector(1|8|96)$/.test(child.name))
    const rest=ejector?.position.y??0
    let shown:Group|undefined
    let held:TipGroup|undefined
    let marked=true
    function update(next?:TipGroup,height=0,diagnostics=true) {
      if(ejector)ejector.position.y=rest+height/1000
      if(next?.matches!==held?.matches || diagnostics!==marked) {
        marked=diagnostics
        shown?.removeFromParent()
        for(const child of shown?.children??[])if(child instanceof InstancedMesh)child.dispose()
        held=next
        shown=next?racks.get(next.rack)?.mount(next,red,yellow,diagnostics):undefined
        mounted[side]=shown
        if(shown&&owner)owner.add(shown)
      }
      if(shown && next)shown.position.y=-next.fall/1000
    }
    return {side,update}
  })
  let old:Vacancies|undefined
  return {
    apply(frame?:ReturnType<Track['sample']>,diagnostics=true) {
      if(old!==frame?.missing) {
        old=frame?.missing
        for(const [id,rack] of racks)rack.update(old?.get(id))
      }
      for(const {side,update} of active)update(frame?.tips[side],frame?.ejector[side],diagnostics)
      if(!frame){red.dispose();yellow.dispose()}
      return mounted
    },
  }
}

export function createMotionView(machine:PlaybackMachine,layout:ReplayLayout,track:Track,
  liquidAt?:(ms:number)=>LiquidSample) {
  const rig=createGantry(machine)
  const {root,installed}=machine
  const bySlot=(slot?:string)=>slot?installed.get(layout.assembly[slot]?.id??''):undefined
  const gripper=bySlot('extension')
  const instances=new Set(installed.values())
  const layers=createSurfaceLayers(instances)
  const equipment=new Map<string,Group>()
  // Controls without a recorded ID (e.g. the gripper) use their hardware
  // identity. The model pool's private ware keys are not queryable aliases.
  const models=new Set(Array.from(layout.wares.values(),w=>w.instance))
  for(const item of Object.values(layout.assembly)){
    if(!item || models.has(item.id))continue
    const node=installed.get(item.id)
    if(node)equipment.set(item.id,node)
  }
  if(gripper)equipment.set('extension',gripper)
  for(const [id,slot] of layout.pipettes??[]){
    const node=bySlot(slot)
    if(node)equipment.set(id,node)
  }
  const tips=tipProjection(machine,layout,layers)
  const lids=new Map<string,{node:Group['children'][number];rest:Group['position']}>()
  for(const [id,slot] of layout.modules) {
    const module=bySlot(slot)
    if(!module)continue
    // A combined carrier shares a deck cutout with its removable magnetic
    // block. Keep the two file IDs independently selectable on that cutout.
    const block=layout.moduleParts?.get(id)==='magnetic' && module.getObjectByName('mod-magnetic')
    if(block instanceof Group)instances.add(block)
    equipment.set(id,block instanceof Group?block:module)
    const node=module.getObjectByName(registration.reader.lid)
    if(node)lids.set(id,{node,rest:node.position.clone()})
  }
  const nodes=new Map<string,{node:Group;parent:Group;position:Group['position'];visible:boolean}>()
  for(const [id,ware] of layout.wares) {
    const node=installed.get(ware.instance)
    if(!node?.parent)throw Error('Missing playback mesh '+ware.name)
    nodes.set(id,{node,parent:node.parent as Group,position:node.position.clone(),visible:node.visible})
  }
  const preview=carryProjection(root,nodes,layers)
  const handoff=handoffProjection(root,layout,layers)
  const liquid=liquidAt && createLiquidView(machine,layout,layers)
  let disposed=false
  /** File IDs stay stable across reparenting and seeks. Never select children
   * merely because they happen to rest on the selected parent at this frame. */
  function resolve(id:string) {
    if(!disposed)return nodes.get(id)?.node??equipment.get(id)
  }
  function highlight(id?:string) {
    if(disposed)return false
    const group=id===undefined?undefined:resolve(id)
    layers.highlight(group)
    return group!==undefined
  }

  function apply(ms:number,diagnostics=true,inspect=false) {
    handoff.clear()
    const frame=track.sample(ms)
    rig.apply(frame.pose)
    if(gripper)projectJoint(gripper,'jaws',frame.jawWidthMm)
    for(const [id,[x,y,z]] of frame.readers) {
      lids.get(id)?.node.position.set(x/1000,z/1000,-y/1000)
    }
    // Rebuild each branch parent-first. A transfer can place a previously
    // independent item onto a parent that was loaded later in the file.
    const seen=new Set<string>()
    function applyNode(id:string) {
      if(seen.has(id))return
      seen.add(id)
      const item=nodes.get(id)
      const place=frame.objects.get(id)
      if(!item)return
      const {node}=item
      if (!place) {
        // An earlier seek can cross this item's first load. Detach it from
        // the future parent so it cannot inherit its movements or occupancy.
        if (node.parent!==root) root.add(node)
        node.visible=false
        node.position.set(0,0,0)
        return
      }
      const pid=place.parentId
      if(pid&&nodes.has(pid))applyNode(pid)
      const owner=place.held?gripper:pid?(nodes.get(pid)?.node??bySlot(layout.modules.get(pid))):
        (machine.anchors.get(place.slot??'')??bySlot(place.slot?.split('+')[0]))
      const parent=owner??root
      if(node.parent!==parent) parent.add(node)
      node.visible=!place.offDeck
      const [x,y,z]=place.position
      node.position.set(x/1000,z/1000,-y/1000)
      if(parent!==root) {
        root.localToWorld(node.position)
        parent.worldToLocal(node.position)
      }
    }
    for(const id of nodes.keys())applyNode(id)
    const mounted=tips.apply(frame,diagnostics)
    if(liquid && liquidAt)liquid.apply(liquidAt(ms),frame,mounted,diagnostics,inspect)
    preview(diagnostics ? frame.carryPreview : undefined)
    if(frame.handoff)handoff.apply(frame.handoff,nodes.get(frame.handoff.id)!.node)
  }
  function dispose() {
    if(disposed)return
    disposed=true
    handoff.dispose()
    preview()
    liquid?.dispose()
    layers.dispose()
    tips.apply()
    rig.reset()
    for(const {node,rest} of lids.values())node.position.copy(rest)
    if(gripper)projectJoint(gripper,'jaws',modelRest)
    for(const item of nodes.values()) {
      if(item.node.parent!==item.parent)item.parent.add(item.node)
      item.node.position.copy(item.position)
      item.node.visible=item.visible
    }
  }
  return {apply,highlight,dispose,resolve,owners:instances as ReadonlySet<Group>}
}
const [modelRest]=anchors.parts.grip.joints.jaws.rangeMm
