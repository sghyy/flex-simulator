import { InstancedMesh, Matrix4, Vector3, type Group } from 'three'
import fit from '../../../data/visual/tip-fit.json' with {type:'json'}
import hw from '../data/hardware.ts'
import type {Ring} from './walls.ts'

export type TipBore = {
  rings:Ring[] // nozzle-local y in mm, ascending from the opening to the filter
  heightAt:(volume:number)=>number
  estimated:boolean
}

// Extract once from the loaded variant. A rack includes several material
// batches per tip. Only the body has a bore down to the tip opening.
export function tipBore(rack:Group,part:string):TipBore|undefined {
  const length=fit.tips[part as keyof typeof fit.tips]?.lengthMm
  if(!length)return
  const matrix=new Matrix4(), point=new Vector3(), normal=new Vector3()
  const [x,y,z]=hw.seatsMm[0]
  let bore:Ring[]=[], limit=-Math.max(...Object.values(fit.pipettes).map(p=>p.visualTipOverlapMm))
  for(const mesh of rack.children) {
    if(!(mesh instanceof InstancedMesh) || !mesh.name.startsWith('tips.') || !mesh.count)continue
    mesh.getMatrixAt(0,matrix)
    // Rack instances may already be hidden by the inventory projection.
    if(!matrix.determinant())continue
    const position=mesh.geometry.getAttribute('position')
    const normals=mesh.geometry.getAttribute('normal')
    let low=Infinity,high=-Infinity
    const levels=new Map<number,number>()
    for(let i=0;i<position.count;i++){
      point.fromBufferAttribute(position,i).applyMatrix4(matrix).multiplyScalar(1000)
      const h=Math.round((point.y-z)*1000)/1000
      low=Math.min(low,h)
      high=Math.max(high,h)
      if(!normals)continue
      normal.fromBufferAttribute(normals,i).transformDirection(matrix)
      const dx=point.x-x, dz=point.z+y, radius=Math.hypot(dx,dz)
      if(normal.x*dx+normal.z*dz < -.1*radius)
        levels.set(h,Math.min(levels.get(h)??Infinity,2*radius))
    }
    if(Math.abs(low+length)<0.1 && levels.size>1){
      bore=[...levels].sort(([a],[b])=>a-b).map(([h,d])=>[d,d,h])
    } else if(low> -length && high<0 && part.startsWith('filter-')){
      limit=Math.min(limit,low)
    }
  }
  // Only used if a replacement mesh omits inward faces. This is a visual
  // taper, never calibration or contact evidence.
  const estimated=!bore.length || bore.at(-1)![2]<limit
  if(estimated)bore=[[0.25,0.25,-length],[2,2,limit]]
  const rings:Ring[]=[]
  for(const row of bore){
    const prev=rings.at(-1)
    if(prev && row[2]>=limit){
      const d=prev[0]+(row[0]-prev[0])*(limit-prev[2])/(row[2]-prev[2])
      rings.push([d,d,limit])
      break
    }
    rings.push(row)
  }
  const cumulative=[0]
  function partial(i:number,f:number){
    const [a,,lo]=rings[i-1], [b,,hi]=rings[i]
    const d=a+(b-a)*f
    return Math.PI*(hi-lo)*f*(a*a+a*d+d*d)/12
  }
  for(let i=1;i<rings.length;i++)cumulative.push(cumulative[i-1]+partial(i,1))
  function heightAt(volume:number){
    if(volume<=0)return -length
    const i=cumulative.findIndex(v=>v>=volume)
    if(i<1)return limit
    const remainder=volume-cumulative[i-1]
    let lo=0,hi=1
    for(let n=0;n<20;n++){
      const mid=(lo+hi)/2
      if(partial(i,mid)<remainder)lo=mid
      else hi=mid
    }
    return rings[i-1][2]+(rings[i][2]-rings[i-1][2])*(lo+hi)/2
  }
  return {rings,heightAt,estimated}
}
