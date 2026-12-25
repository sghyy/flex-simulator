import type {AnalysisCommand} from './types.ts'
import {fluidVolume} from './fluidTime.ts'

type Readiness='ready'|'required'|'unknown'
type State={ready:Readiness;volume?:number}
export type Preparation='implicit'|'explicit'|'already-ready'|'unverified'|'pickup'

// Only infer the hidden preparation when the recording establishes its
// precondition. Keep the two instruments independent and retain omitted fields.
export function createPreparation(){
  const tools=new Map<string,State>()
  return function observe(c:AnalysisCommand):Preparation|undefined{
    const {commandType:type,params:p,result:r}=c
    const id=p.pipetteId??r.pipetteId
    if(!id)return
    const {ready,volume}=tools.get(id)??{ready:'unknown'}
    const amount=fluidVolume(c)
    switch(type){
      case 'loadPipette':
      case 'dropTip':
      case 'dropTipInPlace':
      case 'unsafe/dropTipInPlace':
        tools.set(id,{ready:'required'})
        return
      case 'pickUpTip':
        tools.set(id,{ready:'ready',volume:0})
        return 'pickup'
      case 'configureForVolume':
        tools.set(id,{ready:'required',volume})
        return
      case 'prepareToAspirate':
        tools.set(id,{ready:'ready',volume})
        return ready==='ready'?'already-ready':ready==='required'?'explicit':'unverified'
      case 'blowout':
      case 'blowOutInPlace':
      case 'unsafe/blowOutInPlace':
        tools.set(id,{ready:'required',volume:0})
        return
      case 'dispense':
      case 'dispenseInPlace':
      case 'dispenseWhileTracking':
      case 'pressureDispense': {
        const left=volume===undefined||amount===undefined?undefined:Math.max(0,volume-amount)
        const next=p.pushOut!=null ? p.pushOut===0?'ready':'required':
          left===undefined?'unknown':left<=1e-8?'required':'ready'
        tools.set(id,{ready:next,volume:left})
        return
      }
      case 'aspirate':
      case 'aspirateInPlace':
      case 'aspirateWhileTracking':
      case 'airGapInPlace':
        tools.set(id,{ready:'ready',volume:volume===undefined||amount===undefined?undefined:volume+amount})
        if(ready==='ready')return
        return type==='aspirate'&&ready==='required'?'implicit':'unverified'
    }
  }
}
