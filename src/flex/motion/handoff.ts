import type { Placement, Branches } from '../runtime/instances.ts'
import { caption, type MotionClip } from '../timeline/clip.ts'
import type { ScenePose } from './actions.ts'
import { timing } from './timing.ts'

export type Handoff = {id:string;from:Placement;to:Placement;opacity:number;lift:number}

const ease=(x:number)=>x*x*(3-2*x)
function label(p:Placement,en:boolean){
  return p.offDeck?(en?'Off deck':'甲板外'):p.slot?.replace(/\++$/,'')??(en?'Support':'承载位')
}

/** A manual edit has no measured path. Show two short, separate gestures.
 * Only the invisible midpoint changes the parent of the original branch. */
export function manualHandoff(base:ScenePose,objects:Branches,id:string):MotionClip<ScenePose>{
  const from=base.objects.get(id)!,to=objects.get(id)!
  const route=(en:boolean)=>label(from,en)+' → '+label(to,en)
  const title=caption('manual','人工移交 · '+route(false),'Manual · '+route(true))
  const duration=timing.handoff,mid=duration/2
  const endState={...base,objects,handoff:undefined}
  return {duration,endState,events:[
    {...title,at:0},
    {...caption('release','人工转移','Manual transfer'),at:mid},
  ],segments:[
    {...caption('manualLift',from.offDeck?'从甲板外取件':'人工取起',from.offDeck?'From off deck':'Manual lift'),start:0,end:mid},
    {...caption('manualPlace',to.offDeck?'移至甲板外':'人工放置',to.offDeck?'Move off deck':'Manual place'),start:mid,end:duration},
  ],sample(ms){
    if(ms>=duration)return endState
    const out=ms<mid
    const u=Math.max(0,out?ms:duration-ms)/mid
    const opacity=1-ease(Math.max(0,Math.min(1,(u-.14)/.74)))
    return {...base,objects:out?base.objects:objects,handoff:{id,from,to,opacity,lift:18*ease(u)}}
  }}
}
