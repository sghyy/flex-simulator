import type { ReplayWare } from '../playback/layout.ts'

type Data = Record<string, any>
type VolumePoint = {height:number;volume:number}
type Curve = (volume:number)=>number
type Scale = { evaluate:Curve; estimated:boolean; max:number }

// The section's cross-sectional area is quadratic in z. Integrating its
// three terms also handles rectangular tapers whose aspect ratio changes.
function areaIntegral(section:Data, depth:number) {
  const count = (section.xCount ?? 1) * (section.yCount ?? 1)
  if(!Number.isSafeInteger(count) || count<=0)return
  if(section.shape==='spherical'){
    const radius = section.radiusOfCurvature
    if(!Number.isFinite(radius) || radius<depth || section.bottomHeight!==0)return
    return (z:number)=>count*Math.PI*z*z*(radius-z/3)
  }
  const round=section.shape==='conical'
  if(!round && section.shape!=='cuboidal')return
  const w=round?section.bottomDiameter:section.bottomXDimension
  const h=round?w:section.bottomYDimension
  const topW=round?section.topDiameter:section.topXDimension
  const topH=round?topW:section.topYDimension
  if(![w,h,topW,topH].every(n=>Number.isFinite(n) && n>=0))return
  const dw=(topW-w)/depth, dh=(topH-h)/depth
  const scale=count*(round?Math.PI/4:1)
  return (z:number)=>scale*z*(w*h+z*((dw*h+dh*w)/2+z*dw*dh/3))
}

function sectionsCurve(sections:Data[],depth:number):Scale|undefined {
  let height=0, total=0
  const layers:{base:number;span:number;offset:number;volume:number;volumeAt:Curve}[]=[]
  for(const section of [...sections].sort((a,b)=>a?.bottomHeight-b?.bottomHeight)){
    if(!section || !Number.isFinite(section.bottomHeight) || Math.abs(section.bottomHeight-height)>1e-5
      || !Number.isFinite(section.topHeight) || section.topHeight<=height)return
    const span=section.topHeight-height
    const volumeAt=areaIntegral(section,span)
    if(!volumeAt)return
    const volume=volumeAt(span)
    if(!Number.isFinite(volume) || volume<=0)return
    layers.push({base:height, span, offset:total, volume, volumeAt})
    total+=volume
    height=section.topHeight
  }
  if(!total || Math.abs(height-depth)>1e-5)return
  const evaluate=(v:number)=>{
    if(v<=0)return 0
    for(const layer of layers) {
      const target=v-layer.offset
      if(target>=layer.volume)continue
      let lo=0,hi=layer.span
      for(let i=0;i<32;i++){
        const mid=(lo+hi)/2
        if(layer.volumeAt(mid)<target)lo=mid
        else hi=mid
      }
      return layer.base+(lo+hi)/2
    }
    return depth
  }
  return {evaluate,estimated:false,max:total}
}

function tableCurve(table:VolumePoint[],depth:number):Scale|undefined {
  const entries=[...table].sort((a,b)=>a?.height-b?.height)
  const points=[{height:0,volume:0}]
  for(const p of entries) {
    if(!p || !Number.isFinite(p.height) || !Number.isFinite(p.volume))return
    if(p.height===0 && p.volume===0)continue
    const prev=points.at(-1)!
    if(p.height<=prev.height || p.height>depth+1e-5 || p.volume<=prev.volume)return
    points.push(p)
  }
  if(points.length<2)return
  return {
    max:points.at(-1)!.volume,estimated:false,
    evaluate(v) {
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i]
        if(v<=b.volume)return a.height+(b.height-a.height)*(v-a.volume)/(b.volume-a.volume)
      }
      return points.at(-1)!.height
    },
  }
}

const curves=new WeakMap<ReplayWare,Map<string,Scale|undefined>>()
function scaleFor(ware:ReplayWare,well:string):Scale|undefined {
  const {wells,innerLabwareGeometry}=ware.definition
  if(!wells || !Object.hasOwn(wells,well))return
  const w=wells[well],depth=w?.depth
  if(!Number.isFinite(depth)||depth<=0)return
  const ref=w.geometryDefinitionId
  const shape=innerLabwareGeometry && Object.hasOwn(innerLabwareGeometry,ref) ? innerLabwareGeometry[ref] : undefined
  if(Array.isArray(shape?.heightToVolumeMap)){
    const scale=tableCurve(shape.heightToVolumeMap,depth)
    if(scale)return scale
  }
  if(Array.isArray(shape?.sections)){
    const scale=sectionsCurve(shape.sections,depth)
    if(scale)return scale
  }
  const max=w.totalLiquidVolume
  if(Number.isFinite(max)&&max>0)return {max,estimated:true,evaluate:v=>depth*v/max}
}

/** Display height above this well's floor in mm. Never change the source
 * ledger. Clipped or linearly estimated heights are not contact evidence. */
export function liquidHeight(ware:ReplayWare,well:string,volume:number):{height:number;estimated:boolean}|undefined {
  if(!Number.isFinite(volume))return
  let cache=curves.get(ware)
  if(!cache)curves.set(ware,cache=new Map())
  if(!cache.has(well))cache.set(well,scaleFor(ware,well))
  const scale=cache.get(well)
  if(!scale)return
  const v=Math.max(0,Math.min(volume,scale.max))
  return {height:scale.evaluate(v),estimated:scale.estimated || v!==volume}
}
