// Adapted from Opentrons 10.1.0 (cb3227a0901b52ef7c737ffb530ec492110332c5)
// step-generation/src/utils/misc.ts:249–354 and protocol_engine/state/fluid_stack.py
// Copyright 2015–2025 Opentrons Labworks, Inc. Apache-2.0, see THIRD_PARTY_NOTICES.
// Changes: µL values by ID, native iterators, separate missing/explicit air, immutable views.
import type { FluidLayer, Mixture } from '../liquidTypes.ts'

type Parts = Mixture['components']
type Layers = readonly FluidLayer[]
export type LiquidInfo = {id:string;name:string;description:string;color:string}
const palette = ['#43adcc','#9a7cdc','#88bb5b','#e68c5b','#ce63aa','#2bb59d']
const neutral = '#57bbce'
const epsilon = 1e-9

function swatch(id:string, color:unknown) {
  if (typeof color==='string') {
    if(/^#[a-f\d]{6}([a-f\d]{2})?$/i.test(color))return color.slice(0,7).toLowerCase()
    if(/^#[a-f\d]{3,4}$/i.test(color))return '#'+[...color.slice(1,4)].map(c=>c+c).join('').toLowerCase()
  }
  let hash=0
  for(const c of id)hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0
  return palette[hash%palette.length]
}

export function paletteFor(raw:unknown) {
  const definitions=new Map<string,LiquidInfo>()
  if(raw && typeof raw==='object') for(const [key,row] of Object.entries(raw)){
    if(!row || typeof row!=='object')continue
    const id=String(row.id??key)
    definitions.set(id,{id,name:String(row.displayName??id),description:String(row.description??''),color:swatch(id,row.displayColor)})
  }
  let unknown='@estimated'
  while(definitions.has(unknown))unknown+='?'
  function mix(components:Parts,estimated=false):Mixture {
    const volume=getLocationTotalVolume(components)
    let red=0, green=0, blue=0
    if(volume>0)for(const [id,n] of Object.entries(components)) {
      const color=id===unknown?neutral:definitions.get(id)?.color??swatch(id,null)
      const rgb=parseInt(color.slice(1),16)
      red+=(rgb>>16)*n/volume
      green+=(rgb>>8&255)*n/volume
      blue+=(rgb&255)*n/volume
    }
    const color=volume===0?neutral:'#'+[red,green,blue].map(c=>Math.round(c).toString(16).padStart(2,'0')).join('')
    return {volume,components,color,estimated}
  }
  return {mix,definitions,unknown}
}
export type Palette = ReturnType<typeof paletteFor>

export function getLocationTotalVolume(parts:Parts){
  return Object.values(parts).reduce((total,n)=>total+n,0)
}

export function splitLiquid(request:number, parts:Parts) {
  const total=getLocationTotalVolume(parts)
  const shortage=request-total>epsilon?request-total:0
  if(request>=total)return {source:{},dest:parts,shortage}
  if(request===0)return {source:parts,dest:{},shortage}
  const dest:Record<string,number>=Object.create(null),source:Record<string,number>=Object.create(null)
  for(const [id,n] of Object.entries(parts)) {
    dest[id]=n/total*request
    source[id]=n-dest[id]
  }
  return {source:{...source},dest:{...dest},shortage}
}
export function mergeLiquid(a:Parts,b:Parts):Parts {
  const out={...a}
  for(const [id,n] of Object.entries(b)) {
    Object.defineProperty(out,id,{value:(Object.hasOwn(a,id)?a[id]:0)+n,enumerable:true,configurable:true,writable:true})
  }
  return out
}

export function appendFluid(stack:Layers,layer:FluidLayer,palette:Palette):Layers {
  if(layer.volume<=0)return stack
  const top=stack.at(-1)
  if(!top || top.kind!==layer.kind)return [...stack,layer]
  const merged:FluidLayer=top.kind==='liquid'&&layer.kind==='liquid'
    ?{kind:'liquid',...palette.mix(mergeLiquid(top.components,layer.components),top.estimated||layer.estimated)}
    :{...layer,volume:top.volume+layer.volume}
  return [...stack.slice(0,-1),merged]
}

/** Last entered is closest to the opening. Air contributes time but no well content. */
export function removeFluid(stack:Layers,amount:number,palette:Palette) {
  const layers=stack.slice()
  let transferred:Parts={}
  while(amount>0&&layers.length){
    const next=layers.pop()!
    const taken=Math.min(next.volume,amount)
    if(next.kind==='liquid'){
      const {source,dest}=splitLiquid(taken,next.components)
      transferred=mergeLiquid(transferred,dest)
      if(next.volume>taken)layers.push({kind:'liquid',...palette.mix(source,next.estimated)})
    }else if(next.volume>taken)layers.push({kind:next.kind,volume:next.volume-taken})
    amount-=taken
  }
  return {layers,transferred}
}
