import {CanvasTexture,Scene,Sprite,SpriteMaterial,SRGBColorSpace,Vector3} from 'three'
import type {ReplayPresentation} from '../flex/playback/observers.ts'
import type {viewController} from '../world/camera.ts'

/** Opt-in consumer of the same public port a director or label overlay would use.
 * No recording, transport, raw file, mesh map or private device state is passed in. */
export function replayDemo(port:ReplayPresentation,scene:Scene,view:ReturnType<typeof viewController>,
  showroom:()=>boolean,invalidate:()=>void){
  const canvas=document.createElement('canvas')
  canvas.width=768
  canvas.height=150
  const context=canvas.getContext('2d')!
  const texture=new CanvasTexture(canvas)
  texture.colorSpace=SRGBColorSpace
  const badge=new Sprite(new SpriteMaterial({map:texture,depthTest:false,depthWrite:false,toneMapped:false}))
  badge.name='dev-replay-label'
  badge.layers.set(1)
  badge.scale.set(.146,.0285,1)
  badge.renderOrder=10000
  badge.visible=false
  const point=new Vector3(),offset=new Vector3(.10,.255,.51)
  let restore:(()=>number)|undefined
  let selected:string|undefined,caption='',enabled=false,disposed=false
  const options={follow:true,label:true,highlight:true}
  let unsubscribe:(()=>void)|undefined

  function draw(text:string){
    if(text===caption)return
    caption=text
    context.clearRect(0,0,768,150)
    context.beginPath()
    context.roundRect(6,6,756,118,22)
    context.moveTo(360,122)
    context.lineTo(384,146)
    context.lineTo(408,122)
    context.fillStyle='#091e2ef5'
    context.fill()
    context.fillStyle='#4eead9'
    context.beginPath()
    context.arc(58,65,13,0,Math.PI*2)
    context.fill()
    context.fillStyle='white'
    context.font='600 50px system-ui'
    context.textBaseline='middle'
    context.fillText(text,96,64,623)
    texture.needsUpdate=true
  }
  function clear(){
    if(selected!==undefined)port.highlight()
    selected=undefined
    badge.visible=false
    badge.removeFromParent()
    restore?.()
    restore=undefined
    invalidate()
  }
  function enable(on=true){
    if(disposed||on===enabled)return
    enabled=on
    if(!on){unsubscribe?.();unsubscribe=undefined;clear();return}
    unsubscribe=port.observe(({reason,action})=>{
      if(reason==='exit'||reason==='error'||action.issue||!showroom()){clear();return}
      const id=action.subject
      const location=id && (port.locate(id,action.well)??port.locate(id))
      if(!location){
        if(selected!==undefined)port.highlight()
        selected=undefined
        badge.visible=false
        invalidate()
        return
      }
      if(!options.highlight){
        if(selected!==undefined)port.highlight()
        selected=undefined
      }else if(id!==selected){
        if(!port.highlight(id)){clear();return}
        selected=id
      }
      point.set(location.x,location.y,location.z)
      // Deliberately use an instantaneous, deterministic test view. No second clock.
      if(options.follow){
        restore??=view.bookmark()
        view.standAt(offset.clone().add(point),point,true)
      }
      badge.visible=options.label
      if(options.label){
        if(!badge.parent)scene.add(badge)
        badge.position.copy(point).y+=.087
        draw('#'+action.step+'   '+action.label)
      }
      invalidate()
    })
  }
  enable()
  return Object.freeze({
    enable,get selected(){return selected},get visible(){return badge.visible},
    get caption(){return badge.visible?caption:undefined},
    configure(next:Partial<typeof options>){
      Object.assign(options,next)
      if(!options.follow){restore?.();restore=undefined}
      if(enabled){
        unsubscribe?.()
        enabled=false
        enable()
      }
    },
    dispose(){if(!disposed){enable(false);disposed=true;badge.material.dispose();texture.dispose()}},
  })
}
