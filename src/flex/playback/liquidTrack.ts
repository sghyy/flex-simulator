import type {ReplayLayout} from './layout.ts'
import type {AnalysisCommand} from './types.ts'
import type {LiquidChange,LiquidFrame,LiquidTrack,Mixture} from './liquidTypes.ts'
import type {Difference} from '../timeline/clip.ts'
import {appendFluid,mergeLiquid,paletteFor,removeFluid,splitLiquid,type Palette} from './liquids/mixture.ts'
import {resolveStrokes,type Stroke} from './liquids/targets.ts'

type Seeds=Map<string,Map<string,number>>
type Point={index:number;frame:LiquidFrame;stroke?:Stroke}
const empty:LiquidFrame={wells:new Map(),tips:{}}
const unknownParts=(id:string,amount:number)=>amount>0?{[id]:amount}:{}

function replacePlate(frame:LiquidFrame,id:string,plate:ReadonlyMap<string,Mixture>) {
  return {...frame,wells:new Map(frame.wells).set(id,plate)}
}

function load(frame:LiquidFrame,c:AnalysisCommand,palette:Palette) {
  const {labwareId:id,liquidId,volumeByWell}=c.params
  if(typeof id!=='string'||typeof liquidId!=='string'||!volumeByWell||typeof volumeByWell!=='object')return frame
  const plate=new Map(frame.wells.get(id))
  for(const [name,volume] of Object.entries(volumeByWell)){
    if(typeof volume!=='number'||!Number.isFinite(volume)||volume<0)continue
    // A declaration replaces the amount for this ID. Explicit EMPTY is a known zero.
    const before=plate.get(name)
    const components=before?.estimated?{}:before?.components
    plate.set(name,palette.mix(liquidId==='EMPTY'?{}:{...components,[liquidId]:volume}))
  }
  return replacePlate(frame,id,plate)
}

function groupMouths(op:Stroke){
  const result=new Map<string,string[]>()
  op.mouths.forEach((mouth,i)=>{
    const name=op.wells[i]??''
    const list=result.get(name)
    if(list)list.push(mouth)
    else result.set(name,[mouth])
  })
  return result
}

function shortage(id:string,well:string,mouth:string):Difference {
  return {code:'liquid-shortage',subject:id+' · '+well,well,mouth,
    detail:'孔内已知液量不足，差额以空气显示',detailEn:'Insufficient known liquid, remainder shown as air',
    evidence:'inferred',severity:'warning'}
}

/** Operations affect only the named plate and the current set of channels.
 * The same reducer is used to sum the prefix deficits, save boundaries and
 * evaluate a partial stroke. No clock ticks are integrated into the state. */
function apply(frame:LiquidFrame,op:Stroke,p:number,palette:Palette,
  seed?:Seeds,differences?:Difference[]):LiquidFrame {
  if(p<=0||op.kind==='visit')return frame
  const {kind,side,labwareId:id}=op
  const tips={...frame.tips}
  if(kind==='clear'){
    if(p<1)return frame
    delete tips[side]
    return {...frame,tips}
  }
  const tool=new Map(frame.tips[side])
  tips[side]=tool
  const amount=op.volume*p
  if(kind==='air'){
    for(const mouth of op.mouths)tool.set(mouth,appendFluid(tool.get(mouth)??[],{kind:'air',volume:amount},palette))
    return {...frame,tips}
  }
  const plate=new Map(id?frame.wells.get(id):undefined)
  for(const [name,mouths] of groupMouths(op)){
    const addressed=Boolean(id&&name)
    let well=plate.get(name)??palette.mix({},true)
    const requested=mouths.length*amount
    if(seed&&addressed&&id&&well.estimated){
      // The unknown source is replenished only at new prefix minima. This
      // considers earlier deposits and excludes air or unplayed commands.
      const missing=kind==='aspirate'?Math.max(0,requested-well.volume):0
      const baseline=seed.get(id)??new Map<string,number>()
      baseline.set(name,(baseline.get(name)??0)+missing)
      seed.set(id,baseline)
      if(missing)well=palette.mix(mergeLiquid(well.components,unknownParts(palette.unknown,missing)),true)
    }
    if(kind==='aspirate'){
      if(!addressed)well=palette.mix(unknownParts(palette.unknown,requested),true)
      const {source,dest,shortage:gap}=splitLiquid(requested,well.components)
      const share:Record<string,number>=Object.fromEntries(Object.entries(dest).map(([key,n])=>[key,n/mouths.length]))
      const liquid=palette.mix(share,well.estimated||Object.hasOwn(share,palette.unknown))
      for(const mouth of mouths){
        const previous=tool.get(mouth)??[]
        const filled=appendFluid(previous,{kind:'liquid',...liquid},palette)
        tool.set(mouth,appendFluid(filled,{kind:'shortage',volume:gap/mouths.length},palette))
        if(gap>0&&!well.estimated&&id)differences?.push(shortage(id,name,mouth))
      }
      if(addressed)plate.set(name,palette.mix(source,well.estimated))
    }else{
      let components=well.components
      for(const mouth of mouths){
        const previous=tool.get(mouth)??[]
        const take=kind==='blowout'?previous.reduce((sum,x)=>sum+x.volume,0)*p:amount
        const removed=removeFluid(previous,take,palette)
        tool.set(mouth,removed.layers)
        if(addressed)components=mergeLiquid(components,removed.transferred)
      }
      // The receiving well's volume provenance is independent of the source
      // color. Known EMPTY + an estimated ingredient is still a declared well.
      if(addressed)plate.set(name,palette.mix(components,well.estimated))
    }
  }
  const next={...frame,tips}
  return id&&plate.size?replacePlate(next,id,plate):next
}

function initialAmounts(commands:readonly AnalysisCommand[],strokes:Map<number,Stroke>,palette:Palette) {
  let frame=empty
  const seeds:Seeds=new Map()
  for(const c of commands){
    if(c.commandType==='loadLiquid')frame=load(frame,c,palette)
    const op=strokes.get(c.index)
    if(op)frame=apply(frame,op,1,palette,seeds)
  }
  return seeds
}

/** Build a display-only track for the successful prefix. Retain no per-tick
 * snapshots. Unaffected plates, layers, and channels are structurally shared. */
export function createLiquidTrack(commands:readonly AnalysisCommand[],layout:ReplayLayout,definitions:unknown):LiquidTrack {
  const palette=paletteFor(definitions)
  const strokes=resolveStrokes(commands,layout)
  const seeds=initialAmounts(commands,strokes,palette)
  const changes=new Map<number,LiquidChange>()
  const points:Point[]=[]
  let frame=empty
  function arrive(id:string){
    const amounts=seeds.get(id)
    if(!amounts)return
    const plate=new Map(frame.wells.get(id))
    for(const [name,amount] of amounts){
      if(!plate.has(name))plate.set(name,palette.mix(unknownParts(palette.unknown,amount),true))
    }
    frame=replacePlate(frame,id,plate)
    seeds.delete(id)
  }
  for(const id of layout.initial.keys())arrive(id)
  points.push({index:-1,frame})
  for(const c of commands){
    const {index}=c
    const before=frame
    for(const {id} of layout.arrivals.get(index)??[])arrive(id)
    if(c.commandType==='loadLiquid')frame=load(frame,c,palette)
    const op=strokes.get(index)
    if(op) {
      if(op.labwareId)arrive(op.labwareId)
      const differences:Difference[]=[]
      frame=apply(frame,op,1,palette,undefined,differences)
      if(op.kind!=='clear')changes.set(index,{side:op.side,labwareId:op.labwareId,wells:op.wells,
        mouths:op.mouths,differences})
    }
    if(frame!==before)points.push({index,frame,stroke:op})
  }
  function sample(index:number,progress:number):LiquidFrame {
    let lo=0,hi=points.length
    while(lo<hi){
      const mid=(lo+hi)>>>1
      if(points[mid].index<=index)lo=mid+1
      else hi=mid
    }
    if(lo<2)return points[0].frame
    const point=points[lo-1]
    if(point.index!==index||progress>=1)return point.frame
    const previous=points[lo-2].frame
    return point.stroke&&progress>0?apply(previous,point.stroke,progress,palette):previous
  }
  const track={sample,change:(index:number)=>changes.get(index),definitions:palette.definitions}
  return track
}
