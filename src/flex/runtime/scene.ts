import { DeviceAccess, SceneError, type Owner } from '../sessions/access.ts'
import { change, heads, type Assembly, type Change } from './assembly.ts'
import { Devices, type Device } from './devices.ts'
import { home, type Move, type RigPose } from '../motion/gantry.ts'
import { axisMotion, controlClip, jointMotion, jointValue, lighting, readerMotion, type ControlClip, type ControlFrame } from '../motion/controls.ts'
import { sequence } from '../timeline/clip.ts'
import { spatialSnapshot } from './space.ts'

/** Owns the user's layout. A temporary film never commits into this object. */
export class SceneController {
  readonly devices=new Devices()
  private access=new DeviceAccess()
  private guard:()=>boolean
  private editing=false
  private active?:{clip:ControlClip; item?:Device; time:number; resolve:()=>void; reject:(err:unknown)=>void}
  private rig:RigPose=home
  private door=0
  private light=true
  private revisionId=0
  private location=0
  private view?:{ sample(frame:ControlFrame, item?:Device):void; refresh():void }
  constructor(assembly:Assembly,guard=()=>false) {
    this.guard=guard
    this.devices.reconcile(assembly)
    this.devices.setPoseSource(()=>this.pose)
  }
  space(){
    const parts=new Map(this.devices.all.map(d=>[d.id,d.part]))
    return spatialSnapshot(this.devices.snapshot(),id=>({part:parts.get(id)}))
  }
  inspection(){
    const host=this
    const devices={
      snapshot:()=>host.devices.snapshot(),
      at:(slot:string)=>host.devices.at(slot),
      byId:(id:string)=>host.devices.byId(id),
      get all(){return host.devices.all},
      get modules(){return host.devices.modules},
      get deck(){return host.devices.deck},
    }
    return Object.freeze({devices:Object.freeze(devices),space:()=>host.space(),
      get busy(){return host.busy},get blocked(){return host.blocked},
      get revision(){return host.revision},get assembly(){return host.assembly},
      get pose(){return host.pose},get motion(){return host.motion},
      get railLights(){return host.railLights},get session(){return host.session},
    })
  }
  get assembly(){return this.devices.assembly}
  get revision(){return this.revisionId}
  get locationRevision(){return this.location}
  get pose(){return {...this.rig}}
  get motion(){return {...this.rig,door:this.door}}
  get railLights(){return this.light}
  get busy(){return !!this.active}
  get blocked(){return this.access.active || this.editing || this.busy || this.guard()}
  get session(){return this.access.view}
  get linked(){return heads.includes(this.assembly.left?.part??'')}
  acquire(kind: Owner['kind']) {
    if(this.busy || this.editing)throw new SceneError('DeviceBusy')
    return this.access.acquire(kind)
  }
  release(owner:Owner){
    this.access.release(owner)
    // A wizard owns the visible rig until all temporary hand and door poses are
    // gone. Its layout commit cannot project the final joints while it is live.
    if(owner.kind==='maintenance')this.view?.refresh()
  }
  attach(view:NonNullable<SceneController['view']>){this.view=view}
  prepare(command:Change) {
    const next=change(this.assembly,command)
    this.validateAssembly(next)
    return next
  }
  validateAssembly(next:Assembly) {
    for(const [slot,item] of Object.entries(next)) {
      if(item?.part!=='reader'||!next[slot+'+'])continue
      const reader=this.devices.byId(item.id)
      if(reader?.state.is_lid_on && this.assembly[reader.mount+'+']?.id!==next[slot+'+']?.id)
        throw new SceneError('ReaderLidClosed')
    }
  }
  prepareLayout(next:Assembly,parent?:Owner) {
    if(this.busy||this.editing||(parent?parent.kind!=='maintenance':this.blocked)) throw new SceneError('DeviceBusy')
    this.access.check(parent)
    this.validateAssembly(next)
    const owner=parent??this.acquire('configuration')
    const revision=this.revision
    this.editing=true
    let closed=false,published=false
    const check=()=>{
      if(closed||published||revision!==this.revision)throw new SceneError('StaleLayout')
      this.access.check(owner)
    }
    return {check,commit:()=>{
      check()
      if(next!==this.assembly){ this.devices.reconcile(next); this.revisionId++ }
      published=true
    },close:()=>{
      if(closed)return
      closed=true
      this.editing=false
      if(!parent)this.release(owner)
    }}
  }
  private setPose(pose:RigPose){this.rig={...pose};this.location++}
  servicePath(owner:Owner,name:Move,linked:boolean,start=this.pose) {
    this.access.check(owner)
    if(owner.kind!=='maintenance'||this.busy||this.editing)throw new SceneError('NotMaintenanceOwner')
    const revision=this.revision, origin=this.location
    const action=axisMotion(start,name,this.linked,linked)
    return {path:{duration:action.duration,end:action.endState,at:action.sample},commit:()=>{
      this.access.check(owner)
      if(this.busy||this.editing||revision!==this.revision||origin!==this.location)throw new SceneError('StaleMotion')
      this.setPose(action.endState)
    }}
  }
  finishManual(owner:Owner,value:'home'|boolean) {
    this.access.check(owner)
    if(value==='home')this.setPose(home)
    else this.door=Number(value)
  }
  private play(clip:ControlClip,item?:Device) {
    if(this.blocked)throw new SceneError('DeviceBusy')
    return new Promise<void>((resolve,reject)=>{
      this.active={clip,item,time:0,resolve,reject}
      this.view?.refresh()
      if(!this.view)this.tick(Infinity)
    })
  }
  async home(){await this.play(controlClip(axisMotion(this.pose,'home',this.linked),pose=>({pose})))}
  async setLights(on:boolean){await this.play(controlClip(lighting(on),light=>({light})))}
  async toggle(id:string) {
    const item=this.devices.byId(id)
    if(!item||!['cycler','shaker','reader'].includes(item.part))throw new SceneError('DetachedHardware')
    const from=jointValue(item),to=1-from
    const park=(mode:'home'|'retract')=>controlClip(axisMotion(this.pose,mode,this.linked),pose=>({pose}))
    if(item.part==='reader'){
      const grip=this.devices.at('extension')
      if(!grip||(!to&&this.assembly[item.mount+'+']))throw new SceneError('ReaderUnavailable')
      const clear=park('retract')
      const r=readerMotion(item.mount,!!to,jointValue(grip),this.linked,clear.endState.pose!)
      await this.play(sequence(clear,r.clip),item)
    } else {
      const clear=item.part==='cycler'?park('home'):undefined
      const joint=controlClip(jointMotion(item.part==='shaker',from,to),joint=>({joint,pose:clear?.endState.pose}))
      await this.play(clear?sequence(clear,joint):joint,item)
    }
  }
  tick(delta:number){
    const a=this.active
    if(!a)return
    try{
      a.time=Math.min(a.clip.duration,a.time+delta)
      const frame=a.clip.sample(a.time)
      this.view?.sample(frame,a.item)
      if(a.time<a.clip.duration)return
      if(frame.pose)this.setPose(frame.pose)
      if(frame.light!==undefined)this.light=frame.light
      if(frame.reader&&a.item){
        const {plan}=frame.reader
        this.devices.commit(a.item,{is_lid_on:!plan.opening})
        this.devices.commit(this.devices.at('extension')!,{jawWidthMm:plan.at(plan.duration).jawWidthMm})
      }else if(a.item&&frame.joint!==undefined) {
        const value=frame.joint?'open':'closed'
        this.devices.commit(a.item,a.item.part==='cycler'?{lid_position:value}:{labware_latch_status:value})
      }
      this.active=undefined
      a.resolve()
    }catch(error){this.active=undefined;a.reject(error)}
    this.view?.refresh()
  }
  cancel(){
    const a=this.active
    if(!a)return
    this.active=undefined
    a.reject(new SceneError('Cancelled'))
    this.view?.refresh()
  }
}
