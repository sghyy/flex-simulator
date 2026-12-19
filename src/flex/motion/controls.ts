import { caption, clip, type MotionClip } from '../timeline/clip.ts'
import { travel, type RigPose } from './gantry.ts'
import { planReaderTransfer, type ReaderTransferPlan } from './readerTransfer.ts'
import type { Device } from '../runtime/devices.ts'

// Visual timing in ms. Derive parallel mesh and attachment phases from the same span.
export const timing = Object.freeze({ lid:2050, latch:940, unchanged:120, jaw:180, light:180,
  pulse:230, spin:350, shuttle:4042, seatHold:70, manual:300, status:250, thermalWait:1500 })
export function jointValue(device:Device) {
  const s=device.state
  if(device.part==='grip') return s.jawWidthMm!
  if(device.part==='cycler') return Number(s.lid_position==='open')
  if(device.part==='reader') return Number(!s.is_lid_on)
  return Number(s.labware_latch_status==='open')
}
export function jointMotion(latch:boolean, from:number,to:number) {
  const duration=from===to?timing.unchanged:latch?timing.latch:timing.lid
  const name=caption('joint', (latch?'锁扣':'盖体')+(to?'打开':'闭合'),(to?'Open ':'Close ')+(latch?'latch':'lid'))
  return clip(duration,ms=>from+(to-from)*ms/duration,name,[{...name,at:duration}])
}
export function lighting(on:boolean) {
  const name=caption('light',on?'照明开启':'照明关闭',on?'Lights on':'Lights off')
  return clip(timing.light,()=>on,name,[{...name,at:0}])
}
export function axisMotion(start:RigPose, mode:Parameters<typeof travel>[1], loaded:boolean, linked=loaded,
  selected?:Parameters<typeof travel>[4]) {
  const path=travel(start,mode,loaded,linked,selected)
  const name=mode==='home'?caption('home','归位','Home'):mode==='retract'?caption('retract','收回挂载','Retract'):caption('service','维护位置','Service position')
  return clip(path.duration,path.at,name)
}
export type ControlFrame = {pose?:RigPose; light?:boolean; joint?:number; reader?:{plan:ReaderTransferPlan;ms:number}}
export type ControlClip = MotionClip<ControlFrame>
export function controlClip<T>(source:MotionClip<T>,project:(value:T)=>ControlFrame):ControlClip {
  return {...source,sample:ms=>project(source.sample(ms)),endState:project(source.endState)}
}
export function readerMotion(slot:string,open:boolean,width:number,linked:boolean,pose:RigPose) {
  const plan=planReaderTransfer(slot,open,width,linked,pose)
  return {plan,clip:clip<ControlFrame>(plan.duration,ms=>({pose:plan.at(ms).pose,reader:{plan,ms}}),
      caption('reader','转移读板仪盖','Transfer reader lid'))}
}

export function doorMotion(from:number,to:number) {
  const range=Math.abs(to-from)
  const duration=range?Math.max(320,range*1950):0
  return clip(duration,ms=>{
    const t=duration?ms/duration:1
    return from+(to-from)*t*t*(3-2*t)
  },caption('door','前窗','Front window'))
}
