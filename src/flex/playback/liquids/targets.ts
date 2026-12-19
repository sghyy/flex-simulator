// Adapted from Opentrons 10.1.0 protocol_engine/state/_well_math.py.
// Copyright 2015–2025 Opentrons Labworks, Inc., Apache-2.0. See THIRD_PARTY_NOTICES.
// Keep a well per active mouth, including repeats, rather than yielding a set.
import {toolGeometry, type Side} from '../../motion/tips.ts'
import {fluidTime,fluidVolume} from '../fluidTime.ts'
import type {ReplayLayout} from '../layout.ts'
import type {AnalysisCommand} from '../types.ts'

export type Stroke = {
  side:Side
  index:number
  labwareId?:string
  mouths:string[]
  wells:string[]
  kind:'aspirate'|'dispense'|'blowout'|'air'|'visit'|'clear'
  volume:number
}
type Target={labwareId:string;wellName:string}

function axis(delta:number, count:number, standard:number) {
  if(count===1)return 0
  return count>=standard?delta*Math.floor(count/standard)
    :Math.sign(delta)*Math.floor(Math.abs(delta)/Math.floor(standard/count))
}

function targets(layout:ReplayLayout, target:Target, primary:string, mouths:string[]) {
  const def=layout.wares.get(target.labwareId)?.definition
  const name=target.wellName
  const columns: string[][] | undefined=def?.ordering
  if (!Array.isArray(columns)||!columns.length||!columns.every(Array.isArray))
    return mouths.map(m=>m===primary||Object.keys(def?.wells??{}).length===1?name:'')
  const col=columns.findIndex(column=>column.includes(name))
  if(col<0)return mouths.map(m=>m===primary?name:'')
  const row=columns[col].indexOf(name)
  return mouths.map(m=>{
    const x=col+axis(Number(m.slice(1))-Number(primary.slice(1)),columns.length,12)
    const y=row+axis(m.charCodeAt(0)-primary.charCodeAt(0),columns[col].length,8)
    return columns[x]?.[y]??''
  })
}

const clearTip=new Set(['pickUpTip','dropTip','dropTipInPlace','unsafe/dropTipInPlace'])
const forgetWell=new Set(['moveToCoordinates','moveRelative','moveToAddressableArea',
  'moveToAddressableAreaForDropTip','moveLabware','robot/moveTo','robot/moveAxesTo',
  'robot/moveAxesRelative','home','retractAxis','thermocycler/openLid','thermocycler/closeLid'])
const visitWell=new Set(['moveToWell','touchTip','liquidProbe','tryLiquidProbe'])

/** Interpret references in file order, independently of timeline position and meshes. */
export function resolveStrokes(commands:readonly AnalysisCommand[],layout:ReplayLayout) {
  const steps=new Map<number,Stroke>()
  const active=new Map<Side,{primary:string;mouths:string[]}>()
  const setLayout=(side:Side,options?:Record<string,any>)=>{
    const mouths=toolGeometry(layout,side,options).mouths.filter(m=>m.active).map(m=>m.name)
    const result={primary:options?.primaryNozzle??'A1',mouths}
    active.set(side,result)
    return result
  }
  let current:(Target&{pipetteId:string})|undefined
  for(const command of commands){
    const {commandType:type,index,params:p}=command
    if(forgetWell.has(type)){current=undefined;continue}
    const side=layout.pipettes.get(p.pipetteId)
    if(side!=='left'&&side!=='right')continue
    if(type==='configureNozzleLayout'){
      current=undefined
      // Invalid layouts are reported by the motion decoder at their original cue.
      try{ setLayout(side,p.configurationParams) }catch{active.set(side,{primary:'',mouths:[]})}
      continue
    }
    if(clearTip.has(type)){
      steps.set(index,{index,side,kind:'clear',wells:[],mouths:[],volume:0})
      current=undefined
      continue
    }
    const label=fluidTime(command)?.caption.kind
    if(!label&&!visitWell.has(type))continue
    if(p.labwareId&&p.wellName)current={pipetteId:p.pipetteId,labwareId:p.labwareId,wellName:p.wellName}
    const target=current?.pipetteId===p.pipetteId?current:undefined
    const {mouths,primary}=active.get(side)??setLayout(side)
    const wells=target?targets(layout,target,primary,mouths):[]
    const kind=label==='air'||label==='aspirate'||label==='dispense'||label==='blowout'?label:'visit'
    steps.set(index,{index,kind,side,labwareId:target?.labwareId,mouths,wells,volume:fluidVolume(command)??0})
  }
  return steps
}
