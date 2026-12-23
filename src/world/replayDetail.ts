import {
  Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene,
  Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three'

type Rect = {left:number;upper:number;w:number;h:number}
type Detail = {focus:Vector3; id:string; step:number; rect:Rect; time:number; error:boolean}
const gap = 16

// Reserve a corner only when it is clear of the title card and both endpoints.
export function corner(width:number,height:number,points:Vector3[],camera:PerspectiveCamera,card?:Rect) {
  if (width<820 || height<510) return
  const w = Math.floor(Math.min(300,width*.23,(height-290)*.8)), h = Math.floor(w*.625)
  const upper = 76
  for (const left of [width-gap-w,gap]) {
    if (card && card.upper<upper+h+gap && card.upper+card.h>upper-gap &&
      card.left<left+w+gap && card.left+card.w>left-gap) continue
    if (points.some(p=>{
      const q = p.clone().project(camera)
      const x = (1+q.x)*width/2, y = (1-q.y)*height/2
      return x>left-32 && x<left+w+32 && y>upper-32 && y<upper+h+32
    })) continue
    return {left,upper,w,h}
  }
}

// A high, short section through the roof complements the frontal master shot.
// Cache the small image between refreshes. No canvas readback or second clock.
export function detailView() {
  const target = new WebGLRenderTarget(384,240)
  const lens = new PerspectiveCamera(32,1.6,.84,2)
  const overlay = new Scene(), hud = new OrthographicCamera(0,1,1,0,0,2)
  const plane = new PlaneGeometry(1,1)
  const style = {depthTest:false,depthWrite:false,toneMapped:false}
  const rim = new Mesh(plane,new MeshBasicMaterial(style))
  const frame = new Mesh(plane,new MeshBasicMaterial({...style,map:target.texture}))
  hud.position.z=1
  frame.renderOrder=1
  overlay.add(rim,frame)
  let last:Detail|undefined
  return {
    reset(){last=undefined},
    render(renderer:WebGLRenderer,scene:Scene,d:Detail,width:number,height:number) {
      if (!last || last.id!==d.id || last.step!==d.step || d.time-last.time>=80) {
        const previous = renderer.getRenderTarget()
        try {
          lens.position.copy(d.focus).add(new Vector3(0,.96,.28))
          lens.zoom=3.1
          lens.lookAt(d.focus)
          lens.updateProjectionMatrix()
          renderer.setRenderTarget(target)
          renderer.clear()
          renderer.render(scene,lens)
          last=d
        } finally { renderer.setRenderTarget(previous) }
      }
      const {left,upper,w,h}=d.rect
      hud.right=width
      hud.top=height
      hud.updateProjectionMatrix()
      rim.material.color.set(d.error ? '#ff7068' : '#ffbf6b')
      rim.position.set(left+w/2,height-upper-h/2,0)
      rim.scale.set(w+4,h+4,1)
      frame.position.copy(rim.position)
      frame.scale.set(w,h,1)
      renderer.render(overlay,hud)
    },
    dispose(){target.dispose(); plane.dispose(); rim.material.dispose(); frame.material.dispose()},
  }
}
export type DetailFrame=Detail
