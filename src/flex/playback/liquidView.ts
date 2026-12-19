import { DataTexture, Group, LinearFilter, Material, Mesh, Sprite, SpriteMaterial } from 'three'
import { createLiquidBatch } from '../geometry/liquidBatch.ts'
import { liquidHeight } from '../geometry/liquid.ts'
import { tipBore, type TipBore } from '../geometry/tipBore.ts'
import type { Ring } from '../geometry/walls.ts'
import type { Opening } from '../geometry/shape.ts'
import type { Side, TipGroup } from '../motion/tips.ts'
import type { ScenePose } from '../motion/actions.ts'
import type { LiquidSample, Mixture } from './liquidTypes.ts'
import type { ReplayLayout, ReplayWare } from './layout.ts'
import type { PlaybackMachine } from './viewTypes.ts'

type Batch=ReturnType<typeof createLiquidBatch>
const sides:Side[]=['left','right']
const amber='#ffb433', red='#ff3929'

// Inspect only the current shells. Never mutate shared GLB materials.
// Cache one translucent clone per source, and restore references on every
// scope change, including a direct seek out of a partially drawn command.
function inspection() {
  const copies=new Map<Material,Material>()
  const changed=new Map<Mesh,{material:Mesh['material'];cast:boolean;order:number}>()
  let previous:Group[]=[]
  function fade(mat:Material){
    let copy=copies.get(mat)
    if(!copy){
      copy=mat.clone()
      copy.transparent=true
      copy.depthWrite=false
      copy.opacity=Math.min(.20,mat.opacity*.42)
      copies.set(mat,copy)
    }
    return copy
  }
  function show(groups:Group[]){
    if(groups.length===previous.length && groups.every((g,i)=>g===previous[i]))return
    for(const [mesh,old] of changed){
      mesh.material=old.material
      mesh.castShadow=old.cast
      mesh.renderOrder=old.order
    }
    changed.clear()
    previous=groups
    function visit(group:Group){
      group.traverse(o=>{
        if(!(o instanceof Mesh) || o.userData.replayLiquid || changed.has(o))return
        for(let p=o.parent;p && p!==group;p=p.parent)if(p.userData.instance)return
        if(o.name.startsWith('replay-tip-') && o.name!=='replay-tip-normal')return
        changed.set(o,{material:o.material,cast:o.castShadow,order:o.renderOrder})
        o.material=Array.isArray(o.material)?o.material.map(fade):fade(o.material)
        o.castShadow=false
        o.renderOrder=1
      })
    }
    groups.forEach(visit)
  }
  return {show,dispose(){show([]);for(const mat of copies.values())mat.dispose();copies.clear()}}
}

// One depth-tested warning glyph per action, even on a 96-channel array.
// Keeping this separate from the liquid tint preserves user-defined reds.
function warningIcon(){
  const width=128
  const pixels=new Uint8Array(width*width*4)
  for(let i=0;i<width*width;i++){
    const x=(i%width+.5)*64/width-32, y=(Math.floor(i/width)+.5)*64/width-32
    const r=Math.hypot(x,y)
    const mark=(y>=-5 && y<18 && Math.abs(x)<3.8)||Math.hypot(x,y+14)<4.3
    const light=(mark || r>25)?255:18
    const opacity=Math.min(1,Math.max(0,(30-r)*width/64+.5))
    pixels.set([light,light,light,255*opacity],4*i)
  }
  const map=new DataTexture(pixels,width,width)
  map.magFilter=LinearFilter
  map.minFilter=LinearFilter
  map.needsUpdate=true
  const material=new SpriteMaterial({map,depthWrite:false,toneMapped:false})
  const sprite=new Sprite(material)
  sprite.name='replay-liquid-warning'
  sprite.userData.replayLiquid=true
  sprite.layers.set(1)
  sprite.scale.setScalar(.009)
  sprite.renderOrder=3
  return {
    point(owner:Group,x:number,y:number,z:number,color:string){
      material.color.set(color)
      if(sprite.parent!==owner)owner.add(sprite)
      sprite.position.set(x*.001,z*.001,-y*.001)
    },
    hide(){sprite.removeFromParent()},
    dispose(){sprite.removeFromParent();material.dispose();map.dispose()},
  }
}

const contours=new WeakMap<Opening,Ring[]>()
function contour(hole:Opening) {
  let rings=contours.get(hole)
  if(!rings){
    const {width:w,height:h,rim,bottom}=hole
    rings=hole.rings?[...hole.rings].reverse():[[w,h,bottom]]
    rings.push([w,h,rim])
    contours.set(hole,rings)
  }
  return rings
}

function drawWells(batch:Batch,ware:ReplayWare,state:ReadonlyMap<string,Mixture>){
  batch.reset()
  for(const [name,mix] of state) {
    if(mix.volume<=0)continue
    const hole=ware.profile?.openings.get(name)
    const level=hole && liquidHeight(ware,name,mix.volume)
    if(!hole || !level)continue
    const sides=hole.round?(hole.width>12?48:24):4
    const top=Math.min(hole.rim,hole.bottom+level.height)
    batch.paint(hole.x,hole.y,contour(hole),sides,hole.bottom,top,mix.color,mix.estimated ? .48 : .87)
  }
  batch.finish()
}

function drawTips(batch:Batch,group:TipGroup,bore:TipBore,fluids:LiquidSample['tips'][Side],
  warnings:ReadonlyMap<string,string>,diagnostics:boolean) {
  batch.reset()
  for(const {name,mouth:[x,y,z],entity,active} of group.matches){
    if(!active || !entity)continue
    const layers=fluids?.get(name)??[]
    let total=0,lo=bore.heightAt(0)
    // FluidStack ends at the opening. Leave intentional air transparent.
    for(let i=layers.length-1;i>=0;i--){
      const layer=layers[i]
      total+=layer.volume
      const hi=bore.heightAt(total)
      if(layer.kind==='liquid')
        batch.paint(x,y,bore.rings,16,lo,hi,layer.color,layer.estimated ? .55 : .92,z)
      else if(layer.kind==='shortage' && diagnostics)
        batch.paint(x,y,bore.rings,16,lo,hi,amber,.46,z)
      lo=hi
    }
    const warning=warnings.get(name)
    if(warning){
      // Pair of rings on the outside of the body; distinct even for red liquid.
      const low=bore.rings[0][2]+1.4
      for(const h of [low,low+1.1])
        batch.paint(x,y,[[2.5,2.5,h],[2.5,2.5,h+.55]],16,h,h+.55,warning,1,z)
    }
  }
  batch.finish()
}

/** Each vessel and attached tip set owns its local batch. Parent transforms
 * and visibility already carry the correct state for this absolute frame. */
export function createLiquidView(machine:PlaybackMachine,layout:ReplayLayout) {
  const plates=new Map<string,{batch:Batch;prev?:ReadonlyMap<string,Mixture>}>()
  const streams=new Map<Side,Batch>()
  const rendered=new Map<Side,{matches:TipGroup['matches'];contents:LiquidSample['tips'][Side];diagnostics:boolean}>()
  const noAlerts=new Map<string,string>()
  const bores=new Map<string,TipBore>()
  const lens=inspection()
  const badge=warningIcon()
  const owner=(ware:ReplayWare)=>machine.installed.get(ware.instance)
  for(const [id,ware] of layout.wares){
    const rack=owner(ware)
    if(!rack||!ware.part)continue
    const shape=tipBore(rack,ware.part)
    if(shape)bores.set(id,shape)
  }

  function apply(sample:LiquidSample,frame:ScenePose,mounted:Partial<Record<Side,Group>>,
    diagnostics:boolean,inspect:boolean) {
    const active=sample.active
    const selected=active?.labwareId && layout.wares.get(active.labwareId)
    const vessel=selected?owner(selected):undefined
    const group=active?.side && mounted[active.side]
    const fade:Group[]=[]
    if(inspect && vessel)fade.push(vessel)
    if(inspect && group)fade.push(group)
    lens.show(fade)
    for(const [id,row] of plates)if(!sample.wells.has(id)){
      row.batch.mesh.visible=false
      row.prev=undefined
    }
    for(const [id,state] of sample.wells){
      const ware=layout.wares.get(id)
      if(!ware?.profile || ware.definition.parameters?.isTiprack)continue
      const node=owner(ware)
      if(!node)continue
      let row=plates.get(id)
      if(!row){
        const batch=createLiquidBatch('replay-well-liquid')
        node.add(batch.mesh)
        row={batch}
        plates.set(id,row)
      }
      if(row.prev!==state){
        drawWells(row.batch,ware,state)
        row.prev=state
      }
    }
    const warnings=new Map<string,string>()
    if(diagnostics && active)for(const diff of sample.differences){
      const color=diff.code==='liquid-shortage'?amber:
        diff.code==='liquid-above'||diff.code==='air-submerged'?red:undefined
      if(!color)continue
      for(const key of diff.mouth?[diff.mouth]:active.mouths){
        if(warnings.get(key)!==red)warnings.set(key,color)
      }
    }
    let marked=false
    for(const side of sides){
      const attached=frame.tips[side]
      const parent=mounted[side]
      const bore=attached && bores.get(attached.rack)
      const alerts=active?.side===side?warnings:noAlerts
      const contents=sample.tips[side]
      let batch=streams.get(side)
      if(!attached || !parent || !bore || (!contents?.size && !alerts.size)){
        if(batch)batch.mesh.visible=false
        rendered.delete(side)
        continue
      }
      if(!batch)streams.set(side,batch=createLiquidBatch('replay-tip-liquid'))
      if(batch.mesh.parent!==parent)parent.add(batch.mesh)
      // A change of pose moves the whole group. Do not rebuild 96 columns
      // on every gantry frame while their layer stacks stay the same.
      const last=rendered.get(side)
      if(!alerts.size && last && last.matches===attached.matches && last.contents===contents &&
        last.diagnostics===diagnostics)continue
      drawTips(batch,attached,bore,contents,alerts,diagnostics)
      if(!alerts.size){
        rendered.set(side,{matches:attached.matches,contents,diagnostics})
        continue
      }
      rendered.delete(side)
      for(const {name,mouth,entity} of attached.matches){
        const color=alerts.get(name)
        if(!color || !entity)continue
        const well=sample.differences.find(d=>d.mouth===name && d.well)?.well ??
          active?.wells[active.mouths.indexOf(name)]
        const hole=well && selected && selected.profile?.openings.get(well)
        // The highlighted rings stay on the exact nozzle. The shared glyph
        // belongs above the rim so normal depth testing won't cut it in half.
        if(vessel && hole)badge.point(vessel,hole.x+5,hole.y-4,hole.rim+7,color)
        else badge.point(parent,mouth[0]+5,mouth[1]-4,mouth[2]+bore.rings[0][2]+13,color)
        marked=true
        break
      }
    }
    if(!marked)badge.hide()
  }
  return {
    apply,
    dispose(){
      lens.dispose()
      badge.dispose()
      for(const {batch} of plates.values())batch.dispose()
      for(const batch of streams.values())batch.dispose()
      rendered.clear()
      streams.clear()
      plates.clear()
      bores.clear()
    },
  }
}
