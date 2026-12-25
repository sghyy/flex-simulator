import type {ReplayQuery} from './query.ts'

export type FrameReason='snapshot'|'mount'|'play'|'pause'|'tick'|'rate'|'seek'|'refresh'|'error'|'exit'
type Host = {
  readonly prompt?:boolean
  query:ReplayQuery
  clock:{readonly time:number;readonly playing:boolean;readonly speed:number
    readonly reversed?:boolean;readonly loop?:Readonly<{start:number;end:number}>;readonly previewEnd?:number}
  highlight(id?:string):boolean
  locate(id:string,well?:string):Readonly<{x:number;y:number;z:number}>|undefined
}
export type PresentationFrame=Readonly<{
  prompt?:boolean
  reason:FrameReason
  timeMs:number
  playing:boolean
  speed:number
  reversed?:boolean
  loop?:Readonly<{start:number;end:number}>
  previewEnd?:number
  action:ReturnType<ReplayQuery['getCurrentAction']>
  phase:ReturnType<ReplayQuery['getCurrentPhase']>
  events:ReturnType<ReplayQuery['eventsBetween']>
  query:ReplayQuery
}>
type Observer=(frame:PresentationFrame)=>void
const empty=Object.freeze([])

/** Synchronous after successful projection. Only a running tick crosses events.
 * No observer owns a clock or gets the transport, mutable scene, or raw source. */
export function replayPresentation(current:()=>Host|undefined,redraw:()=>void,
  report:(error:unknown)=>void=error=>console.error('Replay observer detached',error)){
  const observers=new Set<Observer>()
  function publish(reason:FrameReason,fromMs?:number,only?:Observer){
    if(!observers.size)return
    const source=current()
    if(!source)return
    const {clock,query}=source,timeMs=clock.time
    const frame=Object.freeze({reason,timeMs,prompt:source.prompt,playing:clock.playing,speed:clock.speed,query,
      reversed:clock.reversed,loop:clock.loop,previewEnd:clock.previewEnd,
      action:query.getCurrentAction(timeMs),phase:query.getCurrentPhase(timeMs),
      events:reason==='tick'&&fromMs!==undefined&&timeMs>fromMs?query.eventsBetween(fromMs,timeMs):empty})
    for(const listener of only?[only]:[...observers]){
      if(!observers.has(listener))continue
      try{listener(frame)}catch(error){
        observers.delete(listener)
        report(error)
      }
    }
  }
  function observe(listener:Observer){
    observers.add(listener)
    publish('snapshot',undefined,listener)
    return ()=>{observers.delete(listener)}
  }
  const port=Object.freeze({
    observe,
    get query(){return current()?.query},
    locate(id:string,well?:string){return current()?.locate(id,well)},
    highlight(id?:string){
      const source=current()
      if(!source)return false
      const visible=source.highlight(id)
      redraw()
      return visible
    },
  })
  return {port,publish}
}
export type ReplayPresentation=ReturnType<typeof replayPresentation>['port']
