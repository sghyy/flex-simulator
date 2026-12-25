import type {Cue} from './cue.ts'
import type {AnalysisCommand} from './types.ts'
import {registrations} from './layout.ts'
import {routeOf} from './catalogue.ts'
import {transferStrategy} from './semantics.ts'

// Presentation slots keep individual records seekable. Never use these
// intervals to pay off a background task or a human intervention.
export const markerMs=1

export function deviceCost(command:AnalysisCommand,start:number,duration:number,
  stroke:Cue['stroke'],wait:Cue['wait'],preparation:Cue['preparation'],
  segments:NonNullable<Cue['segments']>,visualModule:boolean):NonNullable<Cue['cost']>{
  const {commandType:type,params:p}=command
  const mode=routeOf(type)
  const manual=type==='moveLabware' && transferStrategy(p.strategy)?.via==='manual' ||
    type==='flexStacker/store' && p.strategy==='manual' || type==='unsafe/flexStacker/manualRetrieve'
  const display=registrations.has(type)||mode==='marker'||mode==='annotation'||manual||
    type==='createTimer'||type==='waitForResume'||type==='pause'||type==='setTipState'||type==='reloadLabware'||
    (mode==='moduleState'&&!wait)||mode==='light'
  // Ignore only the presentation segment. Keep real approach, avoidance and
  // return paths even when a marker occurs in the middle of the command.
  const gap=segments.find(s=>s.kind==='fall'||(type==='pickUpTip'&&s.kind==='hold')||
    (s.kind==='module'&&visualModule))
  const omitted=gap?Object.freeze({start:gap.start,end:gap.end,kind:gap.kind}):
    stroke?.estimated?Object.freeze({start:stroke.start,end:stroke.end,kind:'stroke'}):undefined
  const unknown=!!wait?.unknown||type==='dropTip'||type==='dropTipInPlace'||type==='unsafe/dropTipInPlace'||!!stroke?.estimated||manual||mode==='marker'||
    (mode==='annotation'&&type!=='comment'&&preparation!=='already-ready')||
    (preparation!==undefined&&preparation!=='already-ready')||!!p.skipIfMountPositionOk||
    type==='absorbanceReader/read'||type==='absorbanceReader/initialize'||
    type==='heaterShaker/setAndWaitForShakeSpeed'||(type==='vacuumModule/openVent'&&p.equalizeTimeout!=null)
  const before=segments[0]?.start
  const after=segments.at(-1)?.end
  const ms=wait?.ms??(display?0:omitted&&before!==undefined&&after!==undefined?
    Math.max(0,omitted.start-before)+Math.max(0,after-omitted.end):duration)
  const basis=unknown?'partial':display||omitted&&!ms?'display':type==='waitForDuration'?'recorded':'model'
  return {start,end:start+ms,basis,unknown,omitted}
}

// Project a display cursor without advancing the device clock during visual
// placeholders. A counted wait may share its visual interval with a marker.
export function elapsedInCue(c:Cue,at:number){
  const cost=c.cost!
  if(at>=c.end)return cost.end
  if(at<=c.start||cost.start===cost.end)return cost.start
  const gap=cost.omitted
  const elapsed=at-c.start-(gap?Math.max(0,Math.min(at,gap.end)-gap.start):0)
  const span=c.end-c.start-(gap?gap.end-gap.start:0)
  return span>0?cost.start+(cost.end-cost.start)*Math.min(1,Math.max(0,elapsed/span)):cost.start
}

export function conclude(lifecycle:readonly Record<string,any>[],cues:Cue[],at:number,deviceMs:number,
  motion:{finishRun:(ms:number)=>number;sample:(ms:number)=>{tips:object}}){
  const successful=!cues.at(-1)?.issue &&
    (!!lifecycle[0].result||cues.every(c=>c.command.status==='succeeded')) &&
    lifecycle.every(data=>!data.error&&!data.errors?.length &&
      [data.status,data.runStatus].every(s=>s==null||['succeeded','completed','ok'].includes(s)))
  const normal=successful && lifecycle.every(({postRunHardwareState:policy})=>
    policy==null||['homeAndStayEngaged','homeThenDisengage',
      'HOME_AND_STAY_ENGAGED','HOME_THEN_DISENGAGE'].includes(policy))
  // Keep the original terminal frame inspectable. No invented trash position
  // or release of an object when the recording has no cleanup destination.
  const retained=normal && Object.keys(motion.sample(at).tips).length>0
  const extra=normal?motion.finishRun(at):0
  const finish=normal?Object.freeze({start:at,end:at+extra,origin:'inferred' as const,retained}):undefined
  let unresolved=0,recordedMs=0,excludedMs=0
  for(const c of cues){
    if(!c.cost)continue
    const counted=c.cost.end-c.cost.start
    if(c.cost.unknown)unresolved++
    if(c.cost.basis==='recorded')recordedMs+=counted
    excludedMs+=c.end-c.start-counted
  }
  const estimate=Object.freeze({duration:deviceMs+extra,commandMs:deviceMs,finishMs:extra,
    recordedMs,modelMs:deviceMs-recordedMs,displayOnlyMs:Math.max(0,excludedMs),
    unresolved,pauses:cues.filter(c=>c.pause).length,complete:successful&&!unresolved&&!retained})
  return {finish,estimate,duration:at+extra}
}
