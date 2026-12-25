import type {AnalysisCommand} from './types.ts'
import {t} from '../../i18n.ts'

export function milliseconds(value:unknown){
  if(typeof value!=='number'||!Number.isFinite(value)||value<0||!Number.isSafeInteger(Math.round(value*1000)))
    throw Error(t('时长不可用','Invalid duration'))
  return value*1000
}

type Span={ms:number; unknown:boolean}
export type WaitEvidence=Span & {
  minMs:number
  pauseOverlap:string[]
  producers:number[]
  unresolved:string[]
  conflicts:string[]
}
type Task=Span & {
  index:number
  id?:string
  target?:number
  until:number
  observed?:boolean
  interrupted?:boolean
  contention?:boolean
}

// Sum only recorded intervals. A missing ramp or initial state leaves a
// partial estimate. Collapse repetitions algebraically even for large inputs.
function profile(p:AnalysisCommand['params'], initial?:number){
  const rows=p.profileElements??p.profile
  let ms=0,unknown=false,target=initial
  function step(s:any){
    if(s?.holdSeconds==null)unknown=true
    else ms+=milliseconds(s.holdSeconds)
    if(target===undefined||!Number.isFinite(s?.celsius))unknown=true
    else if(target!==s.celsius){
      if(Number.isFinite(s.rampRate)&&s.rampRate>0)
        ms+=milliseconds(Math.abs(target-s.celsius)/s.rampRate)
      else unknown=true
    }
    target=Number.isFinite(s?.celsius)?s.celsius:undefined
  }
  if(!Array.isArray(rows)||!rows.length)return {ms:0,unknown:true}
  for(const row of rows){
    if(!Array.isArray(row?.steps)){step(row);continue}
    const n=row.repetitions
    if(!Number.isSafeInteger(n)||n<1||!row.steps.length){unknown=true;continue}
    row.steps.forEach(step)
    if(n>1){
      const first=ms
      row.steps.forEach(step)
      ms+=(ms-first)*(n-2)
    }
  }
  return {ms,unknown,target}
}

// A replay-local dependency index. 'observed' means a successful barrier
// already covered this work, even when its elapsed duration was unavailable.
export function createSchedule(){
  const ids=new Map<string,Task>()
  const groups=new Map<string,Task>()
  const ambiguous=new Set<string>()
  let lastPause=-1
  function barrier(items:[string,Task|undefined][],now:number):WaitEvidence{
    const result:WaitEvidence={ms:0,minMs:0,pauseOverlap:[],unknown:false,producers:[],unresolved:[],conflicts:[]}
    for(const [key,task] of items){
      if(task)result.producers.push(task.index)
      if(!task||task.interrupted){
        result.unresolved.push(key)
        if(task)result.conflicts.push(key)
        continue
      }
      if(task.observed)continue
      if(task.contention)result.conflicts.push(key)
      const remaining=Math.max(0,task.until-now)
      result.ms=Math.max(result.ms,remaining)
      if(task.index<lastPause && remaining>0)result.pauseOverlap.push(key)
      else result.minMs=Math.max(result.minMs,remaining)
      if(task.unknown)result.unresolved.push(key)
      task.observed=true
    }
    result.unknown=result.unresolved.length>0||result.minMs<result.ms
    return result
  }

  // Called in input order. Compilation stops on the first error, and any
  // prefix recompile builds a fresh index, never reading the failed suffix.
  return function schedule(c:AnalysisCommand,now:number,pause=false):WaitEvidence|undefined{
    const {commandType:type,params:p,result:r,index}=c
    if(pause)lastPause=index
    const key=r.task_id??r.taskId??p.task_id??p.taskId
    const id=typeof key==='string' && key ? key:undefined
    function register(span:Span & {target?:number},group?:string,replace=false){
      const task:Task={...span,index,id,until:now+span.ms}
      if(!Number.isSafeInteger(Math.round(task.until))||span.ms>0&&task.until<=now)throw Error(t('时长不可用','Invalid duration'))
      if(group){
        const old=groups.get(group)
        if(old&&!old.observed){
          if(replace)old.interrupted=true
          // Without a finish event, a busy resource can cancel the later
          // task. Do not treat either predicted end as proof of success.
          else if(old.id && id && (old.unknown||old.until>now)){
            task.unknown=true
            task.contention=true
          }
        }
        groups.set(group,task)
      }
      if(id){
        if(ids.has(id))ambiguous.add(id)
        ids.set(id,task)
      }
      return task
    }
    if(type==='createTimer'){
      register({ms:milliseconds(r.time??p.time),unknown:false})
      return
    }
    if(type==='waitForTasks'){
      const keys=p.task_ids??p.taskIds
      if(!Array.isArray(keys)||keys.some(k=>typeof k!=='string'||!k))
        throw Error(t('任务引用无效','Invalid task reference'))
      return barrier([...new Set<string>(keys)].map(k=>[k,ambiguous.has(k)?undefined:ids.get(k)]),now)
    }
    if(!p.moduleId||!type.includes('/'))return
    const prefix=p.moduleId+'/'
    const channel=type.includes('Lid')?'lid':type.startsWith('thermocycler/')?'block':
      type.startsWith('vacuumModule/')?'vacuum':type.includes('ShakeSpeed')||type.endsWith('/deactivateShaker')?'shake':'temperature'
    const group=prefix+channel
    const prev=groups.get(group)
    const initial=prev?.observed?prev.target:undefined
    const command=type.split('/')[1]
    if(['deactivate','deactivateBlock','deactivateLid','deactivateHeater','deactivateShaker','stopVacuum'].includes(command)){
      if(prev&&!prev.observed)prev.interrupted=true
      groups.delete(group)
    }else if(['waitForTemperature','waitForBlockTemperature','waitForLidTemperature'].includes(command)){
      const match=p.celsius==null||p.celsius===prev?.target
      return barrier([[prev?.id??group,match?prev:undefined]],now)
    }else if(['runProfile','runExtendedProfile','startRunExtendedProfile'].includes(command)){
      const task=register(profile(p,initial),group)
      if(command!=='startRunExtendedProfile')return barrier([[id??group,task]],now)
    }else if(['setTargetBlockTemperature','setTargetLidTemperature','setTargetTemperature'].includes(command)){
      const target=r.targetBlockTemperature??r.targetLidTemperature??r.targetTemperature??p.celsius
      const delta=initial===undefined?NaN:Math.abs(initial-target)
      const rate=p.ramp_rate
      const known=delta===0||Number.isFinite(delta)&&Number.isFinite(rate)&&rate>0
      const ramp=known&&delta?milliseconds(delta/rate):0
      register({ms:ramp+milliseconds(p.holdTimeSeconds??0),target,unknown:!known},group,channel==='temperature')
    }else if(command==='setShakeSpeed'){
      register({ms:0,unknown:true},group,true)
    }else if(channel==='vacuum'&&command.startsWith('start')){
      register({ms:milliseconds(p.duration??0),unknown:true},group)
    }
  }
}
