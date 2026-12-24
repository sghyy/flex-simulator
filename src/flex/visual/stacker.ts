import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import { AnimationClip, Group, InstancedMesh, InterpolateLinear, Matrix4, Mesh, Quaternion, Vector3 } from 'three'
import { hopperProfile, type Inventory } from '../runtime/hopper.ts'

// One projection for both recorded transfers and the reversible product preview.
// The authored GLB owns the entire path. Only the external home is a deck seat.
export function stackerRig(group: Group) {
  const model = group.getObjectByName('mod-tower')!
  const joints = anchors.parts.stacker.joints
  const clip = AnimationClip.findByName(model.animations, joints.shuttle.clips[0])
  const door = AnimationClip.findByName(model.animations, joints.door.clips[0])?.tracks[0]
  if (!clip || !door) throw Error('Missing Flex Stacker joint clip')
  const duration = clip.duration
  const hinge = model.getObjectByName(door.name.split('.')[0])!
  const closed = new Quaternion().fromArray(door.values)
  const open = new Quaternion().fromArray(door.values,door.values.length-4)
  const tracks = clip.tracks.map(track => {
    const [name, property] = track.name.split('.')
    const node = model.getObjectByName(name)
    if (!node || property !== 'position' || track.getInterpolation() !== InterpolateLinear)
      throw Error('Unexpected stacker shuttle track')
    const curve = track.InterpolantFactoryMethodLinear()
    return { node, curve, latch: name.startsWith('HOPPER_LATCH_') }
  })
  const anchor = (name: string) => {
    const node = model.getObjectByName(name)
    if (!node) throw Error('Missing stacker anchor '+name)
    return (out = new Vector3()) => group.worldToLocal(node.getWorldPosition(out))
  }
  const contact = anchor('HOPPER_CONTACT_DATUM_ANCHOR')()
  const home = anchor('SHUTTLE_HOME_DATUM_ANCHOR')()
  const seat = anchor('LABWARE_PLACEMENT_ORIGIN_ANCHOR')
  const lift = clip.tracks.find(t => t.name === 'SHUTTLE_Z_PLATFORM.position')!
  let peak = 0
  for (let i=1;i<lift.times.length;i++)
    if (lift.values[3*i+1]>lift.values[3*peak+1]) peak=i
  const pickup = lift.times[peak]/clip.duration
  const point = new Vector3(), extended = new Vector3()
  function sample(u: number, pitch = 0) {
    for (const {node,curve} of tracks) node.position.fromArray(curve.evaluate(u*duration))
    seat(point)
    if (u < pickup) point.copy(contact)
    // Once released, keep the fingers clear until the next item's base reaches
    // the sill. Thin plates and tall racks reach that point at different times.
    const rise = Math.max(0,point.y + pitch - contact.y)
    if (pitch && u > pickup && u*duration > lift.times[peak+1]) {
      const span = Math.min(0.003,pitch/2)
      const fraction = Math.min(1,rise/span)
      for (const {node,curve,latch} of tracks) if (latch)
        node.position.fromArray(curve.evaluate(lift.times[peak])).lerp(
          extended.fromArray(curve.evaluate(lift.times[peak+1])),fraction)
    }
    return {point, rise}
  }
  return {home,contact,sample,door(u:number){hinge.quaternion.slerpQuaternions(closed,open,u)}}
}

// Keep one separate carrier. All other copies of each primitive, including
// per-seat tip meshes, share a single GPU instance buffer per primitive.
export function fitInventory(group: Group, stock: Inventory, unit: Group, rig:ReturnType<typeof stackerRig>) {
  const pitch = hopperProfile(stock).pitch / 1000
  const rest = new Group()
  rest.name = 'hopper.remaining'
  unit.name = 'hopper.bottom'
  unit.updateMatrixWorld(true)
  if (stock.count>1) unit.traverseVisible(o=>{
    if (!(o instanceof Mesh)) return
    const seats = o instanceof InstancedMesh ? o.count : 1
    const batch = new InstancedMesh(o.geometry,o.material,seats*(stock.count-1))
    batch.layers.mask=o.layers.mask
    batch.renderOrder=o.renderOrder
    batch.receiveShadow=o.receiveShadow
    batch.castShadow=o.castShadow
    const local=new Matrix4(), matrix=new Matrix4()
    for(let i=0;i<stock.count-1;i++) for(let j=0;j<seats;j++){
      if(o instanceof InstancedMesh) o.getMatrixAt(j,local)
      matrix.makeTranslation(0,pitch*i,0).multiply(o.matrixWorld).multiply(local)
      batch.setMatrixAt(i*seats+j,matrix)
    }
    batch.computeBoundingSphere()
    rest.add(batch)
  })
  group.add(rest,unit)
  function project(progress:number){
    const {point,rise}=rig.sample(progress,pitch)
    unit.position.copy(point)
    rest.position.copy(rig.contact)
    rest.position.y+=rise
  }
  project(0)
  return project
}
