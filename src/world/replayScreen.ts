import { MathUtils, type PerspectiveCamera, type Vector3 } from 'three'
import { safeArea } from '../ui/safeFrame.ts'

type ScreenPoint = (x:number, y:number) => Vector3

/** Frame the physical LCD straight on. The same projected rectangle maps CSS
 * pointer coordinates back to the panel, independent of GPU resolution. */
export function frameScreen(camera:PerspectiveCamera, focus:Vector3, point:ScreenPoint,
  w:number, h:number, compact:boolean) {
  const edges=safeArea()
  const width=w-edges.left-edges.right, height=h-edges.top-edges.bottom
  const scale=Math.max(.35,Math.min(1,width/368))
  const top=edges.top+(compact?0:58)*scale
  const bottom=edges.bottom+(compact?69:height/scale<450?142:159)*scale
  const available=Math.max(1,h-top-bottom)
  const a=point(0,0), right=point(1024,0).sub(a), up=a.clone().sub(point(0,600))
  const density=.92*Math.min(width/right.length(),available/up.length())
  const cx=edges.left+width/2, cy=top+available/2
  const distance=.32
  focus.copy(point(512,300))
  camera.position.copy(right).cross(up).normalize().multiplyScalar(distance).add(focus)
  const previous=camera.up.clone()
  camera.up.copy(up).normalize()
  camera.lookAt(focus)
  camera.up.copy(previous)
  camera.zoom=2*distance*Math.tan(MathUtils.degToRad(camera.fov/2))*density/h
  camera.setViewOffset(w,h,w/2-cx,h/2-cy,w,h)
  camera.updateMatrixWorld()
  const sw=right.length()*density, sh=up.length()*density
  return (x:number,y:number)=>{
    const u=(x-cx)/sw+.5, v=(y-cy)/sh+.5
    if(u>=0&&u<1&&v>=0&&v<1)return {x:u*1024,y:v*600,width:sw,height:sh}
  }
}
