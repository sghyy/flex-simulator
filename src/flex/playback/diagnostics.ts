import hw from '../data/hardware.ts'
import { liquidHeight } from '../geometry/liquid.ts'
import { stageOrigin, toolGeometry } from '../motion/tips.ts'
import type { ScenePose } from '../motion/actions.ts'
import type { Cue } from './timeline.ts'
import type { Difference, MotionEvent } from '../timeline/clip.ts'
import type { LiquidTrack } from './liquidTypes.ts'
import type { ReplayLayout } from './layout.ts'
import { fluidVolume } from './fluidTime.ts'

// Display tolerance in mm, not a measurement or a robot constraint.
const margin=0.1
export function surfaceDifference(x:number,y:number,z:number,well:Record<string,number>,height:number,air:boolean) {
  if(![x,y,z,height].every(Number.isFinite)||height<=0||z < -margin)return false
  const inside=well.diameter>0?Math.hypot(x,y)<well.diameter/2:
    Math.abs(x)<well.xDimension/2&&Math.abs(y)<well.yDimension/2
  return inside && (air?z<height-margin:z>height+margin)
}

function mark(at:number,differences:Difference[]):MotionEvent {
  const first=differences[0]
  return {kind:'diagnostic',at,label:first.detail,en:first.detailEn,differences}
}

/** Read-only overlay on completed motion and volume tracks. All marker times
 * live in the existing stroke. No new cue, time, pose or ledger entry. */
export function annotateLiquids(cues:Cue[],track:LiquidTrack,layout:ReplayLayout,
  motion:{sample:(ms:number)=>ScenePose}){
  const tools={left:toolGeometry(layout,'left'),right:toolGeometry(layout,'right')}
  const estimates=new Set<string>()
  for(const cue of cues){
    const stroke=cue.stroke
    if(cue.issue||!stroke)continue
    const {index,commandType}=cue.command
    const change=track.change(index)
    const id=change?.labwareId,side=change?.side
    if(!id||!side)continue
    const ware=layout.wares.get(id)
    if(!ware)continue
    const start=track.sample(index,0).wells.get(id)
    if(!start)continue
    const extra:MotionEvent[]=[]
    const times=(f:number)=>stroke.start+(stroke.end-stroke.start)*f
    const count=new Map<string,number>()
    for(const name of change.wells)count.set(name,(count.get(name)??0)+1)
    const amount=fluidVolume(cue.command)??0
    const demand=(name:string)=>amount*(count.get(name)??0)
    // An empty source is flagged at onset, a partly filled source only at
    // depletion. Group simultaneous channels into one navigable event.
    const gaps=new Map<number,Difference[]>()
    for(const d of change.differences){
      const name=d.well!
      const ratio=(start.get(name)?.volume??0)/demand(name)
      const at=times(Number.isFinite(ratio)?Math.min(1,ratio):0)
      if(!gaps.has(at))gaps.set(at,[])
      gaps.get(at)!.push(d)
    }
    for(const [at,items] of gaps)extra.push(mark(at,items))
    if(!estimates.has(id)&&change.wells.some(name=>start.get(name)?.estimated)){
      estimates.add(id)
      extra.push(mark(stroke.start,[{code:'liquid-estimate',severity:'info',subject:id,evidence:'inferred',
        detail:'未声明起始量，半透明液体为推算',detailEn:'Initial volume not recorded · translucent estimate'}]))
    }
    const air=commandType==='airGapInPlace'
    if(air||commandType.startsWith('aspirate')){
      const initial=motion.sample(stroke.start)
      const base=initial.objects.get(id)?.position
      const group=initial.tips[side]
      const mount=hw.mounts[side]
      const findings=new Map<number,Difference[]>()
      if(group&&base&&amount>0){
        const moving=cue.segments?.some(s=>s.kind==='tracking')
        const frames=Array.from({length:moving?33:9},(_,i)=>{
          const fraction=i/(moving?32:8)
          return {fraction,pose:motion.sample(times(fraction)).pose}
        })
        for(const match of group.matches){
          if(!match.entity||!match.active)continue
          const mouth=match.name, name=change.wells[change.mouths.indexOf(mouth)]
          const well=ware.definition.wells?.[name],v=start.get(name)
          if(!well||!v||v.estimated||v.volume<=0||liquidHeight(ware,name,v.volume)?.estimated!==false)continue
          const x=stageOrigin[0]+mount[0]+match.mouth[0]-base[0]-well.x
          const y=stageOrigin[1]+mount[1]+match.mouth[1]-base[1]-well.y
          const z=stageOrigin[2]+mount[2]+match.mouth[2]-tools[side].overlap-group.length-base[2]-well.z
          // A height warning ends at the exact depletion boundary, even if
          // the display sample just after that boundary would still flag it.
          const cutoff=air?stroke.end:times(Math.min(1,v.volume/demand(name)))
          let onset:number|undefined
          const close=(end:number)=>{
            if(onset===undefined || onset>=end)return
            if(!findings.has(onset))findings.set(onset,[])
            findings.get(onset)!.push({code:air?'air-submerged':'liquid-above',severity:'warning',
              evidence:'inferred',subject:id+' · '+name,well:name,mouth,untilMs:end,
              detail:air?'吸气时枪头在液面下':'吸液时枪头高于液面',
              detailEn:air?'Opening below surface during air gap':'Opening above surface during aspiration'})
            onset=undefined
          }
          for(const {fraction,pose} of frames){
            if(times(fraction)>=cutoff)break
            const height=liquidHeight(ware,name,v.volume-(air?0:fraction*demand(name)))
            if(height&&!height.estimated&&surfaceDifference(x+pose.x,y+pose.y,z+pose[side],well,height.height,air))
              onset??=times(fraction)
            else close(times(fraction))
          }
          close(cutoff)
        }
      }
      for(const [at,items] of findings)extra.push(mark(at,items))
    }
    if(extra.length)cue.events=[...cue.events??[],...extra].sort((a,b)=>a.at-b.at)
  }
}
