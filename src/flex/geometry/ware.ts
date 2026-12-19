import { shapeProfile, type ShapeProfile, type PointMm } from './shape.ts'
import { matchingPart } from './catalogue.ts'

/** Definition space in mm, Z up. Deliberately independent of live parent,
 * rendered mesh identity, declaration order and playback diagnostics. */
export type WareGeometry = {
  id: string
  part?: string
  name: string
  definition: Record<string, any>
  profile?: ShapeProfile
  min: PointMm
  max: PointMm
  width: number
  grip: PointMm
  gripHeightSource?: 'origin' | 'bottom' | 'estimated'
  height: number
}

/** GLB matching never changes the supplied object's grip or width. */
export function describeWare(id:string,name:string,d:WareGeometry['definition']):WareGeometry {
  const profile=shapeProfile(d,name)
  const {min,max}=profile
  const part=matchingPart(name,d,profile)
  const gripHeightSource=d.gripHeightFromLabwareOrigin!=null?'origin':
    d.gripHeightFromLabwareBottom!=null?'bottom':'estimated'
  const height=gripHeightSource==='origin'?d.gripHeightFromLabwareOrigin:d.gripHeightFromLabwareBottom
  if(gripHeightSource!=='estimated'&&!Number.isFinite(height))throw Error('Invalid grip height for '+name)
  const z=gripHeightSource==='origin'?height:gripHeightSource==='bottom'?min[2]+height:(min[2]+max[2])/2
  const grip:PointMm=[(min[0]+max[0])/2,(min[1]+max[1])/2,z]
  return {id,name,part,definition:d,profile,min,max,width:max[1]-min[1],grip,gripHeightSource,
    height:max[2]}
}
