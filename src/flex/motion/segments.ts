import type { RigPose } from './gantry.ts'
import type { TransferStage } from './gripper.ts'
import { caption, type Segment, type MotionEvent, type Caption } from '../timeline/clip.ts'

const titles:Record<TransferStage['phase'],[string,string]>={
  preclose:['夹爪收拢','Close jaws'],approach:['靠近','Approach'],open:['张开','Open jaws'],
  descend:['下降','Descend'],grasp:['夹持','Grasp'],lift:['抬起','Lift'],carry:['搬运','Carry'],
  lower:['下放','Lower'],seat:['对位','Seat'],release:['松开','Release'],withdraw:['收回','Withdraw'],rest:['待机','Rest'],
}
export function transferPhases(stages:readonly TransferStage[],releaseAt?:number) {
  const events:MotionEvent[]=[], segments:Segment[]=[]
  let last:TransferStage['hold']='source'
  for(const {phase,hold,startMs:start,endMs:end} of stages){
    segments.push({...caption(phase,...titles[phase]),start,end})
    if(hold!==last){
      const name=hold==='carried'?caption('attach','转挂夹爪','Held by gripper'):caption('release','放置到位','Placed')
      events.push({...name,at:hold==='carried'?start:releaseAt??start})
      last=hold
    }
  }
  return {segments,events}
}
export function axisLabel(a:RigPose,b:RigPose):Caption {
  const delta=b.left-a.left||b.right-a.right||b.extension-a.extension
  if(a.x!==b.x||a.y!==b.y)return delta?caption('direct','空间直移','Direct move'):caption('xy','水平移动','Horizontal')
  return delta>0?caption('lift','抬升','Lift'):caption('down','下降','Lower')
}
